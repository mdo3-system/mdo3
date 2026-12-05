<?php
/**
 * public/api/review_cases.php
 *
 * mdo3 審査情報DB 検索・閲覧・照合済みデータ登録 API
 * - アクセス制御 (サーバー側強制検証):
 *   - 閲覧・検索 (GET): 10万円・50万円プログラム受講期間中(1年間)、または卒業生で有効なツールサブスク契約がある会員のみ許可
 *   - 一括登録・更新 (POST): 管理者 (role = admin / staff) のみ許可（ローカルLLM＋人手照合済みJSON取込対応）
 * - レート制限・監査ログ記録付き
 */

header('Content-Type: application/json; charset=UTF-8');

$authPaths = [
    __DIR__ . '/../src/auth_sso.php',
    __DIR__ . '/../../src/auth_sso.php'
];
foreach ($authPaths as $ap) {
    if (file_exists($ap)) {
        require_once $ap;
        break;
    }
}

if (!class_exists('MDO3_Auth')) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'auth_module_missing']);
    exit;
}

MDO3_Auth::sendCorsHeaders();

$user = MDO3_Auth::getCurrentUser();
if (!$user) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'error'   => 'unauthorized',
        'message' => 'ログインが必要です。'
    ]);
    exit;
}

// 審査情報DBの閲覧権限チェック
if (empty($user['permissions']['can_use_review_db'])) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'error'   => 'review_db_forbidden',
        'message' => '審査情報DBは実務マスタープログラム（10万円・50万円）の受講期間中（1年間）、および2年目以降にツールサブスク契約を継続されている卒業生限定の機能です。'
    ]);
    exit;
}

$pdo = MDO3_Auth::getPDO();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$ip = $_SERVER['REMOTE_ADDR'] ?? null;

// 短時間の大量アクセス検知 (直近5分間に120回超で一時ブロック)
try {
    $rateStmt = $pdo->prepare("SELECT COUNT(*) FROM review_access_logs WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 5 MINUTE)");
    $rateStmt->execute([$user['id']]);
    if ((int)$rateStmt->fetchColumn() > 120 && empty($user['permissions']['is_admin'])) {
        http_response_code(429);
        echo json_encode([
            'success' => false,
            'error'   => 'rate_limited',
            'message' => '短時間に多数のリクエストが検知されました。しばらく時間をおいて再度お試しください。'
        ]);
        exit;
    }
} catch (Exception $e) {
    // ログテーブル未作成時はスキップ
}

if ($method === 'GET') {
    $part = trim($_GET['part'] ?? '');
    $stories = trim($_GET['stories'] ?? '');
    $reviewType = trim($_GET['review_type'] ?? '');
    $q = trim($_GET['q'] ?? '');
    $caseCode = trim($_GET['case_code'] ?? '');
    $includeDrafts = !empty($user['permissions']['is_admin']) && !empty($_GET['include_drafts']);

    $where = [];
    $params = [];

    if (!$includeDrafts) {
        $where[] = 'is_published = 1';
        $where[] = 'needs_human_review = 0';
    }
    if ($caseCode !== '') {
        $where[] = 'case_code = ?';
        $params[] = $caseCode;
    }
    if ($part !== '') {
        $where[] = 'part_category = ?';
        $params[] = $part;
    }
    if ($stories !== '') {
        $where[] = 'stories = ?';
        $params[] = $stories;
    }
    if ($reviewType !== '') {
        $where[] = 'review_type = ?';
        $params[] = $reviewType;
    }
    if ($q !== '') {
        $where[] = '(issue_summary LIKE ? OR resolution_summary LIKE ? OR technical_background LIKE ? OR learning_points LIKE ?)';
        $like = '%' . $q . '%';
        array_push($params, $like, $like, $like, $like);
    }

    $whereSql = count($where) ? ('WHERE ' . implode(' AND ', $where)) : '';
    $sql = "SELECT case_code, review_type, agency_category, building_use, stories, structure_type,
                   part_category, law_standard_period, issue_summary, technical_background,
                   resolution_summary, learning_points, needs_human_review, is_published, updated_at
            FROM review_cases
            {$whereSql}
            ORDER BY case_code DESC
            LIMIT 100";

    try {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        // 閲覧ログ記録
        try {
            $action = $caseCode !== '' ? 'view' : 'search';
            $summary = substr("part={$part};stories={$stories};q={$q}", 0, 250);
            $logStmt = $pdo->prepare("INSERT INTO review_access_logs (user_id, action, case_code, query_summary, ip_address) VALUES (?, ?, ?, ?, ?)");
            $logStmt->execute([$user['id'], $action, $caseCode ?: null, $summary, $ip]);
        } catch (Exception $e) {}

        echo json_encode([
            'success' => true,
            'count'   => count($rows),
            'cases'   => $rows
        ]);
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'error'   => 'db_query_failed'
        ]);
    }
    exit;
}

// POST: 管理者による匿名化・照合済みレコードの一括登録/更新
if ($method === 'POST') {
    if (empty($user['permissions']['is_admin'])) {
        http_response_code(403);
        echo json_encode(['success' => false, 'error' => 'admin_only']);
        exit;
    }

    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    $items = isset($payload['cases']) && is_array($payload['cases']) ? $payload['cases'] : (isset($payload['case_code']) ? [$payload] : []);

    if (empty($items)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'empty_cases']);
        exit;
    }

    $upserted = 0;
    $sql = "INSERT INTO review_cases
            (case_code, review_type, agency_category, building_use, stories, structure_type,
             part_category, law_standard_period, issue_summary, technical_background,
             resolution_summary, learning_points, needs_human_review, is_published)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
             review_type = VALUES(review_type),
             agency_category = VALUES(agency_category),
             building_use = VALUES(building_use),
             stories = VALUES(stories),
             structure_type = VALUES(structure_type),
             part_category = VALUES(part_category),
             law_standard_period = VALUES(law_standard_period),
             issue_summary = VALUES(issue_summary),
             technical_background = VALUES(technical_background),
             resolution_summary = VALUES(resolution_summary),
             learning_points = VALUES(learning_points),
             needs_human_review = VALUES(needs_human_review),
             is_published = VALUES(is_published)";
    $stmt = $pdo->prepare($sql);

    foreach ($items as $c) {
        if (empty($c['case_code']) || empty($c['issue_summary']) || empty($c['resolution_summary'])) {
            continue;
        }
        $stmt->execute([
            trim($c['case_code']),
            $c['review_type'] ?? '確認申請（許容応力度計算）',
            $c['agency_category'] ?? null,
            $c['building_use'] ?? '専用住宅',
            $c['stories'] ?? '2階建て',
            $c['structure_type'] ?? '木造軸組工法',
            $c['part_category'] ?? 'その他',
            $c['law_standard_period'] ?? '2025年4月改正法準拠',
            $c['issue_summary'],
            $c['technical_background'] ?? null,
            $c['resolution_summary'],
            $c['learning_points'] ?? null,
            isset($c['needs_human_review']) ? (int)$c['needs_human_review'] : 1,
            isset($c['is_published']) ? (int)$c['is_published'] : 0
        ]);
        $upserted++;
    }

    try {
        $logStmt = $pdo->prepare("INSERT INTO review_access_logs (user_id, action, query_summary, ip_address) VALUES (?, 'import', ?, ?)");
        $logStmt->execute([$user['id'], "upserted={$upserted}", $ip]);
    } catch (Exception $e) {}

    echo json_encode([
        'success'  => true,
        'upserted' => $upserted
    ]);
    exit;
}

http_response_code(405);
echo json_encode(['success' => false, 'error' => 'method_not_allowed']);
