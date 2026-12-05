<?php
/**
 * src/auth_sso.php
 * 
 * mdo3.com 共通SSO (Single Sign-On) 認証 & 4権限 (Entitlements) 管理ライブラリ
 * - ドメイン共通クッキー (Domain=.mdo3.com) によるセッション管理・1端末同時ログイン制限
 * - 独立4権限の厳密判定:
 *   1. 教育動画 (education): 10万/50万プログラム受講期間中 (1年間)
 *   2. 計算ツール (tools): プログラム受講期間中(全ツール) または 有効ツールサブスク契約範囲
 *   3. コミュニティ掲示板 (community): プログラム受講期間中 または 有効ツールサブスク期間中
 *   4. 審査情報DB (review_db): 10万/50万プログラム受講期間中(1年間)、以降は卒業生かつ有効ツールサブスク契約があれば利用可
 */

class MDO3_Auth {
    private static $pdo = null;
    const COOKIE_NAME = 'mdo3_session_token';
    const COOKIE_DOMAIN = '.mdo3.com';

    public static function getPDO() {
        if (self::$pdo === null) {
            $host = getenv('DB_HOST') ?: 'localhost';
            $name = getenv('DB_NAME') ?: 'mdo3_toolapp';
            $user = getenv('DB_USER') ?: 'mdo3_toolapp0001';
            $pass = getenv('DB_PASS') ?: 'koki2656@';

            if (file_exists(__DIR__ . '/../.env')) {
                $env = @parse_ini_file(__DIR__ . '/../.env');
                if (is_array($env)) {
                    $host = $env['DB_HOST'] ?? $host;
                    $name = $env['DB_NAME'] ?? $name;
                    $user = $env['DB_USER'] ?? $user;
                    $pass = $env['DB_PASS'] ?? $pass;
                }
            }

            self::$pdo = new PDO("mysql:host={$host};dbname={$name};charset=utf8mb4", $user, $pass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC
            ]);
        }
        return self::$pdo;
    }

    /**
     * CORSヘッダーの安全な設定 (.mdo3.com サブドメイン間 Credentials 対応)
     */
    public static function sendCorsHeaders() {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if ($origin && preg_match('#^https?://([a-z0-9-]+\.)?mdo3\.com(:\d+)?$#i', $origin)) {
            header("Access-Control-Allow-Origin: {$origin}");
            header("Vary: Origin");
        } else {
            header("Access-Control-Allow-Origin: https://mdo3.com");
        }
        header("Access-Control-Allow-Credentials: true");
        header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
        header("Access-Control-Allow-Headers: Content-Type, X-Requested-With");
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }

    /**
     * マジックリンクトークンを検証し、ドメイン共通セッションを発行
     */
    public static function verifyMagicLink($token) {
        $pdo = self::getPDO();
        $now = date('Y-m-d H:i:s');

        $stmt = $pdo->prepare("SELECT m.*, u.email, u.name, u.role, u.status 
                               FROM magic_links m 
                               JOIN users u ON m.user_id = u.id 
                               WHERE m.token = ? AND m.expires_at > ? AND m.used_at IS NULL");
        $stmt->execute([$token, $now]);
        $record = $stmt->fetch();

        if (!$record) {
            return ['success' => false, 'error' => '無効または有効期限切れのログインリンクです。'];
        }

        if ($record['status'] !== 'active') {
            return ['success' => false, 'error' => 'アカウントが無効化されています。管理者にお問い合わせください。'];
        }

        // トークンを使用済みに更新
        $upd = $pdo->prepare("UPDATE magic_links SET used_at = ? WHERE id = ?");
        $upd->execute([$now, $record['id']]);

        // 【単一端末制限 (Single Session)】過去の既存セッションを全削除（他端末は即座に無効化）
        $delOld = $pdo->prepare("DELETE FROM sessions WHERE user_id = ?");
        $delOld->execute([$record['user_id']]);

        // 共通セッショントークン生成 (128文字)
        $sessionToken = bin2hex(random_bytes(64));
        $expiresAt = date('Y-m-d H:i:s', strtotime('+30 days'));
        $ip = $_SERVER['REMOTE_ADDR'] ?? null;
        $ua = substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 500);

        $sessStmt = $pdo->prepare("INSERT INTO sessions (session_token, user_id, ip_address, user_agent, expires_at) 
                                   VALUES (?, ?, ?, ?, ?)");
        $sessStmt->execute([$sessionToken, $record['user_id'], $ip, $ua, $expiresAt]);

        // ドメイン共通クッキーの発行 (.mdo3.com)
        setcookie(self::COOKIE_NAME, $sessionToken, [
            'expires'  => time() + (30 * 86400),
            'path'     => '/',
            'domain'   => self::COOKIE_DOMAIN,
            'secure'   => true,
            'httponly' => true,
            'samesite' => 'Lax'
        ]);

        // 最終ログイン日時更新
        $lastLog = $pdo->prepare("UPDATE users SET last_login_at = ? WHERE id = ?");
        $lastLog->execute([$now, $record['user_id']]);

        return [
            'success'     => true,
            'user'        => $record,
            'redirect_to' => $record['redirect_to'] ?: 'https://app.mdo3.com/'
        ];
    }

    /**
     * 現在のログインユーザー・有効契約・4権限マトリクスを取得
     */
    public static function getCurrentUser() {
        $token = $_COOKIE[self::COOKIE_NAME] ?? ($_COOKIE['auth_session'] ?? null);
        if (!$token) {
            return null;
        }

        $pdo = self::getPDO();
        $now = date('Y-m-d H:i:s');
        $nowTs = time();

        $stmt = $pdo->prepare("SELECT u.*, s.expires_at as session_expires
                               FROM sessions s
                               JOIN users u ON s.user_id = u.id
                               WHERE s.session_token = ? AND s.expires_at > ?");
        $stmt->execute([$token, $now]);
        $user = $stmt->fetch();

        if (!$user || ($user['status'] ?? '') !== 'active') {
            return null;
        }
        unset($user['password_hash']);

        // 1. サブスクリプション情報の取得 (全履歴から有効分と過去受講歴を判定)
        $subStmt = $pdo->prepare("SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC");
        $subStmt->execute([$user['id']]);
        $allSubs = $subStmt->fetchAll();

        $activeSubs = [];
        $hasProgramSubHistory = false;
        foreach ($allSubs as $sub) {
            $tier = $sub['plan_tier'] ?? '';
            if (in_array($tier, ['master_video_annual', 'master_ojt_500k', 'alumni_all_access_annual'], true)) {
                $hasProgramSubHistory = true;
            }

            $st = $sub['status'] ?? '';
            $periodEnd = isset($sub['current_period_end']) ? (int)$sub['current_period_end'] : 0;

            // active / trialing は有効 (periodEndが設定されていれば期限内であること)
            // canceled でも解約予約で current_period_end が未来なら契約終了日まで利用可能
            $isValidActive = in_array($st, ['active', 'trialing'], true) && ($periodEnd === 0 || $periodEnd > $nowTs);
            $isGraceCanceled = ($st === 'canceled' && $periodEnd > $nowTs);

            if ($isValidActive || $isGraceCanceled) {
                $activeSubs[] = $sub;
            }
        }
        $user['subscriptions'] = $activeSubs;

        // 2. entitlements テーブル (教育・全ツール・審査DBの期限付き権限) の取得
        $activeEntitlements = [];
        $hasProgramEntitlementHistory = false;
        try {
            $entStmt = $pdo->prepare("SELECT * FROM entitlements WHERE user_id = ? ORDER BY id DESC");
            $entStmt->execute([$user['id']]);
            $allEnts = $entStmt->fetchAll();
            foreach ($allEnts as $ent) {
                if (in_array($ent['source'] ?? '', ['master_100k', 'master_500k'], true) ||
                    ($ent['entitlement_type'] ?? '') === 'education') {
                    $hasProgramEntitlementHistory = true;
                }
                $entStatus = $ent['status'] ?? '';
                $exp = $ent['expires_at'] ?? null;
                if ($entStatus === 'active' && ($exp === null || strtotime($exp) > $nowTs)) {
                    $activeEntitlements[] = $ent;
                }
            }
        } catch (Exception $e) {
            // マイグレーション実行前でも安全に動作させるフォールバック
            $activeEntitlements = [];
        }
        $user['entitlements'] = $activeEntitlements;

        // 3. 4権限と卒業生資格の算出
        $user['permissions'] = self::computePermissions($user, $activeSubs, $activeEntitlements, ($hasProgramSubHistory || $hasProgramEntitlementHistory));
        $user['is_alumni'] = $user['permissions']['is_alumni'] ? 1 : 0;

        return $user;
    }

    /**
     * 会員属性と4つの独立権限を厳密に計算
     */
    public static function computePermissions($user, $activeSubs, $activeEntitlements, $hasProgramHistory = false) {
        $role = $user['role'] ?? 'user';
        $isStaffOrAdmin = in_array($role, ['admin', 'staff'], true);
        $isAlumniFlag = !empty($user['is_alumni']) || $hasProgramHistory;

        $inProgramPeriod = false;
        $hasToolEntitlement = false;
        $hasDirectReviewDbEntitlement = false;

        foreach ($activeEntitlements as $ent) {
            $type = $ent['entitlement_type'] ?? '';
            if ($type === 'education') {
                $inProgramPeriod = true;
            } elseif ($type === 'tools_all') {
                $hasToolEntitlement = true;
            } elseif ($type === 'review_db') {
                $hasDirectReviewDbEntitlement = true;
            }
        }

        $hasActiveToolSub = false;
        $allowedTools = [];

        foreach ($activeSubs as $sub) {
            $tier = $sub['plan_tier'] ?? '';
            $target = $sub['target_tool'] ?? 'all';

            // チケット単発以外のサブスクを有効ツール契約とみなす
            if ($tier === 'master_ticket_spot') {
                continue;
            }
            if ($tier === 'master_video_annual' || $tier === 'master_ojt_500k') {
                $inProgramPeriod = true;
                $isAlumniFlag = true;
                $hasActiveToolSub = true;
                $allowedTools[] = 'all';
                continue;
            }

            $hasActiveToolSub = true;
            $allowedTools[] = $target;
        }

        if ($isStaffOrAdmin || $inProgramPeriod || $hasToolEntitlement) {
            $allowedTools[] = 'all';
        }
        $allowedTools = array_values(array_unique($allowedTools));

        $hasAnyToolAccess = $isStaffOrAdmin || $inProgramPeriod || $hasToolEntitlement || $hasActiveToolSub;

        // ルール適用:
        // 1. 教育動画: 10万・50万プログラム期間中 (1年間)
        $canUseEducation = $isStaffOrAdmin || $inProgramPeriod;
        // 2. 計算ツール: プログラム期間中 または 有効ツールサブスク契約あり
        $canUseTools = $hasAnyToolAccess;
        // 3. コミュニティ掲示板: サブスク期間中のユーザーは全員ログイン可能
        $canUseCommunity = $hasAnyToolAccess;
        // 4. 審査情報DB: 50万・10万プログラム期間中の1年間、以降は卒業生かつツールのサブスク契約があればログイン可能
        $canUseReviewDb = $isStaffOrAdmin || $inProgramPeriod || $hasDirectReviewDbEntitlement || ($isAlumniFlag && $hasActiveToolSub);
        // 5. 卒業生専用プラン (29,800円/年) 選択権: 卒業生またはプログラム受講者のみ
        $canSelectAlumniPlan = $isStaffOrAdmin || $isAlumniFlag || $inProgramPeriod;

        return [
            'is_admin'               => $isStaffOrAdmin,
            'is_alumni'              => (bool)$isAlumniFlag,
            'in_program_period'      => (bool)$inProgramPeriod,
            'has_active_tool_sub'    => (bool)$hasActiveToolSub,
            'can_use_education'      => (bool)$canUseEducation,
            'can_use_tools'          => (bool)$canUseTools,
            'can_use_community'      => (bool)$canUseCommunity,
            'can_use_review_db'      => (bool)$canUseReviewDb,
            'can_select_alumni_plan' => (bool)$canSelectAlumniPlan,
            'allowed_tools'          => $allowedTools
        ];
    }

    /**
     * 権限種別ごとの認可チェック ('education', 'tools', 'community', 'review_db', 'alumni_plan')
     */
    public static function hasEntitlement($permissionType) {
        $user = self::getCurrentUser();
        if (!$user || empty($user['permissions'])) {
            return false;
        }
        $p = $user['permissions'];
        switch ($permissionType) {
            case 'education':   return !empty($p['can_use_education']);
            case 'tools':       return !empty($p['can_use_tools']);
            case 'community':   return !empty($p['can_use_community']);
            case 'review_db':   return !empty($p['can_use_review_db']);
            case 'alumni_plan': return !empty($p['can_select_alumni_plan']);
            default:            return false;
        }
    }

    /**
     * 指定ツールの利用権限チェック
     * @param string $tool 'all' または 'app', 'az', 'core_pack', 個別ツールID等
     */
    public static function hasAccess($tool = 'all') {
        $user = self::getCurrentUser();
        if (!$user) return false;
        $perms = $user['permissions'] ?? [];
        if (!empty($perms['is_admin'])) return true;

        $allowed = $perms['allowed_tools'] ?? [];
        if (in_array('all', $allowed, true)) {
            // AZ斜め壁は専用契約または管理者・個別指定が必要（全ツール使い放題とは別枠の場合を考慮）
            if ($tool === 'az') {
                return in_array('az', $allowed, true);
            }
            return true;
        }
        return in_array($tool, $allowed, true);
    }
}
