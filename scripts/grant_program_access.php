<?php
/**
 * scripts/grant_program_access.php
 *
 * 50万円 実案件OJT伴走プログラム（請求書払い）や法人振込の10万円プログラム受講者に対し、
 * メールアドレス指定で1年間の4権限（教育動画・全ツール・掲示板・審査情報DB）＋卒業生資格（is_alumni=1）を付与する管理CLIツール。
 *
 * 使い方:
 *   php scripts/grant_program_access.php <email> [master_500k|master_100k] [name]
 */

$authPaths = [
    __DIR__ . '/../src/auth_sso.php',
    '/home/mdo3/mdo3.com/public_html/src/auth_sso.php'
];
foreach ($authPaths as $ap) {
    if (file_exists($ap)) {
        require_once $ap;
        break;
    }
}
require_once __DIR__ . '/../src/stripe_webhook_handler.php';

$email = $argv[1] ?? '';
$source = $argv[2] ?? 'master_500k';
$name = $argv[3] ?? '';

if (!$email || strpos($email, '@') === false) {
    fwrite(STDERR, "Usage: php scripts/grant_program_access.php <email> [master_500k|master_100k] [name]\n");
    exit(1);
}

$pdo = MDO3_Auth::getPDO();
$stmt = $pdo->prepare("SELECT id FROM users WHERE email = ?");
$stmt->execute([$email]);
$row = $stmt->fetch();

if ($row) {
    $userId = (int)$row['id'];
    if ($name !== '') {
        $u = $pdo->prepare("UPDATE users SET name = ?, status = 'active' WHERE id = ?");
        $u->execute([$name, $userId]);
    }
} else {
    $i = $pdo->prepare("INSERT INTO users (email, name, role, status, is_alumni, password_hash) VALUES (?, ?, 'user', 'active', 1, '')");
    $i->execute([$email, $name]);
    $userId = (int)$pdo->lastInsertId();
}

grantProgramEntitlements($pdo, $userId, $source, 1);

$periodEnd = strtotime('+1 year');
$planTier = ($source === 'master_500k') ? 'master_ojt_500k' : 'master_video_annual';
$subChk = $pdo->prepare("SELECT id FROM subscriptions WHERE user_id = ? AND target_tool = 'all'");
$subChk->execute([$userId]);
$subRow = $subChk->fetch();
if ($subRow) {
    $uSub = $pdo->prepare("UPDATE subscriptions SET plan_tier = ?, status = 'active', current_period_end = ?, updated_at = NOW() WHERE id = ?");
    $uSub->execute([$planTier, $periodEnd, $subRow['id']]);
} else {
    $iSub = $pdo->prepare("INSERT INTO subscriptions (user_id, target_tool, plan_tier, status, current_period_end, created_at, updated_at) VALUES (?, 'all', ?, 'active', ?, NOW(), NOW())");
    $iSub->execute([$userId, $planTier, $periodEnd]);
}

echo "[SUCCESS] Granted 1-year program entitlements + alumni status to {$email} (user_id={$userId}, source={$source}, until=" . date('Y-m-d', $periodEnd) . ")\n";
