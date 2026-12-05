<?php
/**
 * src/stripe_webhook_handler.php
 * 
 * mdo3 Stripe Webhook イベント処理コアモジュール
 * - 署名検証 + webhook_events テーブルによるイベント二重処理防止（冪等性保証）
 * - 対象イベント:
 *   - checkout.session.completed (新規決済完了 & サブスク開始 / 10万円プログラム4権限自動付与)
 *   - customer.subscription.updated (期間更新・プラン変更・解約予約時の期間満了維持)
 *   - customer.subscription.deleted (契約期間満了による終了)
 *   - invoice.payment_failed (決済失敗・past_due移行)
 */

require_once __DIR__ . '/auth_sso.php';

function grantProgramEntitlements($pdo, $userId, $source = 'master_100k', $years = 1) {
    // 1. 卒業生フラグをON
    try {
        $updUser = $pdo->prepare("UPDATE users SET is_alumni = 1 WHERE id = ?");
        $updUser->execute([$userId]);
    } catch (Exception $e) {
        // マイグレーション前フォールバック
    }

    // 2. 教育動画・全ツール・審査情報DBの3権限を1年間付与
    $expiresAt = date('Y-m-d H:i:s', strtotime("+{$years} year"));
    $types = ['education', 'tools_all', 'review_db'];

    try {
        foreach ($types as $t) {
            $chk = $pdo->prepare("SELECT id FROM entitlements WHERE user_id = ? AND entitlement_type = ? AND source = ?");
            $chk->execute([$userId, $t, $source]);
            $existing = $chk->fetch();

            if ($existing) {
                $u = $pdo->prepare("UPDATE entitlements SET status = 'active', expires_at = ?, updated_at = NOW() WHERE id = ?");
                $u->execute([$expiresAt, $existing['id']]);
            } else {
                $i = $pdo->prepare("INSERT INTO entitlements (user_id, entitlement_type, source, status, starts_at, expires_at) VALUES (?, ?, ?, 'active', NOW(), ?)");
                $i->execute([$userId, $t, $source, $expiresAt]);
            }
        }
    } catch (Exception $e) {
        // マイグレーション前フォールバック
    }
}

function handleStripeWebhookPayload($payload, $sigHeader) {
    $webhookSecret = getenv('STRIPE_WEBHOOK_SECRET');
    $stripeSecretKey = getenv('STRIPE_SECRET_KEY');
    $envCandidates = [
        __DIR__ . '/../.env',
        '/home/mdo3/mdo3.com/public_html/app/.env'
    ];
    foreach ($envCandidates as $ec) {
        if ((!$webhookSecret || !$stripeSecretKey) && file_exists($ec)) {
            $env = @parse_ini_file($ec);
            if (is_array($env)) {
                $webhookSecret = $webhookSecret ?: ($env['STRIPE_WEBHOOK_SECRET'] ?? '');
                $stripeSecretKey = $stripeSecretKey ?: ($env['STRIPE_SECRET_KEY'] ?? '');
            }
        }
    }

    // 署名手動検証 (SDK非依存・軽量セキュア実装)
    $items = explode(',', (string)$sigHeader);
    $timestamp = null;
    $signatures = [];
    foreach ($items as $item) {
        $parts = explode('=', trim($item), 2);
        if (count($parts) === 2) {
            if ($parts[0] === 't') $timestamp = $parts[1];
            if ($parts[0] === 'v1') $signatures[] = $parts[1];
        }
    }

    if (!$timestamp || empty($signatures)) {
        http_response_code(400);
        return ['status' => 'bad_signature_header'];
    }

    $signedPayload = $timestamp . '.' . $payload;
    $expectedSignature = hash_hmac('sha256', $signedPayload, $webhookSecret);

    $verified = false;
    foreach ($signatures as $sig) {
        if (hash_equals($expectedSignature, $sig)) {
            $verified = true;
            break;
        }
    }

    if (!$verified) {
        http_response_code(400);
        return ['status' => 'signature_verification_failed'];
    }

    $event = json_decode($payload, true);
    if (!$event || !isset($event['type'])) {
        http_response_code(400);
        return ['status' => 'invalid_json'];
    }

    $pdo = MDO3_Auth::getPDO();
    $eventId = $event['id'] ?? '';
    $type = $event['type'];
    $data = $event['data']['object'] ?? [];

    // 【冪等性保証】同一 Stripe イベントID の二重処理を防止
    if ($eventId !== '') {
        try {
            $dupStmt = $pdo->prepare("SELECT id FROM webhook_events WHERE stripe_event_id = ?");
            $dupStmt->execute([$eventId]);
            if ($dupStmt->fetch()) {
                http_response_code(200);
                return ['status' => 'duplicate_ignored', 'event_id' => $eventId];
            }
            $recStmt = $pdo->prepare("INSERT INTO webhook_events (stripe_event_id, event_type, payload_summary) VALUES (?, ?, ?)");
            $recStmt->execute([$eventId, $type, substr($payload, 0, 1000)]);
        } catch (Exception $e) {
            // webhook_events テーブル未作成環境でも決済処理を止めない
        }
    }

    switch ($type) {
        case 'checkout.session.completed':
            $userId = (int)($data['client_reference_id'] ?? ($data['metadata']['user_id'] ?? 0));
            $customerId = $data['customer'] ?? '';
            $subId = $data['subscription'] ?? null;
            $meta = $data['metadata'] ?? [];
            $planKey = $meta['plan_key'] ?? ($meta['plan'] ?? 'all_access_monthly');
            if ($planKey === 'video_annual') {
                $planKey = 'master_video_annual';
            }
            $targetTool = $meta['target_tool'] ?? 'all';

            // Payment Link 経由等で userId が未設定の場合、メールアドレスから会員特定または自動生成
            if ($userId <= 0) {
                $email = $data['customer_details']['email'] ?? ($data['customer_email'] ?? '');
                if ($email) {
                    $uStmt = $pdo->prepare("SELECT id FROM users WHERE email = ?");
                    $uStmt->execute([$email]);
                    $uRow = $uStmt->fetch();
                    if ($uRow) {
                        $userId = (int)$uRow['id'];
                    } else {
                        $custName = $data['customer_details']['name'] ?? '';
                        $insU = $pdo->prepare("INSERT INTO users (email, name, role, status, password_hash) VALUES (?, ?, 'user', 'active', '')");
                        $insU->execute([$email, $custName]);
                        $userId = (int)$pdo->lastInsertId();
                    }
                }
            }

            if ($userId > 0) {
                // 10万円マスタープログラム購入時は4権限と卒業生フラグを付与
                if ($planKey === 'master_video_annual') {
                    grantProgramEntitlements($pdo, $userId, 'master_100k', 1);
                }

                // 単発チケット以外の場合は subscriptions テーブルを upsert
                if ($planKey !== 'master_ticket_spot') {
                    $defaultPeriodEnd = (strpos($planKey, 'annual') !== false)
                        ? strtotime('+1 year')
                        : strtotime('+32 days');

                    $stmt = $pdo->prepare("SELECT id FROM subscriptions WHERE user_id = ? AND target_tool = ?");
                    $stmt->execute([$userId, $targetTool]);
                    $existing = $stmt->fetch();

                    if ($existing) {
                        $upd = $pdo->prepare("UPDATE subscriptions SET 
                            stripe_customer_id = ?, 
                            stripe_subscription_id = ?, 
                            plan_tier = ?, 
                            status = 'active', 
                            current_period_end = ?,
                            updated_at = NOW() 
                            WHERE id = ?");
                        $upd->execute([$customerId, $subId, $planKey, $defaultPeriodEnd, $existing['id']]);
                    } else {
                        $ins = $pdo->prepare("INSERT INTO subscriptions 
                            (user_id, target_tool, plan_tier, stripe_customer_id, stripe_subscription_id, status, current_period_end, created_at, updated_at) 
                            VALUES (?, ?, ?, ?, ?, 'active', ?, NOW(), NOW())");
                        $ins->execute([$userId, $targetTool, $planKey, $customerId, $subId, $defaultPeriodEnd]);
                    }
                }
            }
            break;

        case 'customer.subscription.updated':
            $subId = $data['id'] ?? '';
            $status = $data['status'] ?? 'active';
            $currentPeriodEnd = isset($data['current_period_end']) ? (int)$data['current_period_end'] : null;

            if ($subId) {
                $upd = $pdo->prepare("UPDATE subscriptions SET 
                    status = ?, 
                    current_period_end = COALESCE(?, current_period_end), 
                    updated_at = NOW() 
                    WHERE stripe_subscription_id = ?");
                $upd->execute([$status, $currentPeriodEnd, $subId]);
            }
            break;

        case 'customer.subscription.deleted':
            $subId = $data['id'] ?? '';
            $endedAt = isset($data['ended_at']) ? (int)$data['ended_at'] : time();
            if ($subId) {
                $upd = $pdo->prepare("UPDATE subscriptions SET 
                    status = 'canceled', 
                    current_period_end = ?,
                    updated_at = NOW() 
                    WHERE stripe_subscription_id = ?");
                $upd->execute([$endedAt, $subId]);
            }
            break;

        case 'invoice.payment_failed':
            $subId = $data['subscription'] ?? '';
            if ($subId) {
                $upd = $pdo->prepare("UPDATE subscriptions SET 
                    status = 'past_due', 
                    updated_at = NOW() 
                    WHERE stripe_subscription_id = ?");
                $upd->execute([$subId]);
            }
            break;
    }

    http_response_code(200);
    return ['status' => 'success', 'event' => $type];
}
