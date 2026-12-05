<?php
/**
 * public/api/check_auth.php
 * 
 * 認証・セッション・4権限確認API (mdo3.com / app.mdo3.com 共通)
 * - 実セッション検証 (MDO3_Auth::getCurrentUser) に基づき、正確な契約状態と
 *   4権限 (ツール / コミュニティ掲示板 / 教育動画 / 審査情報DB) および卒業生資格を返却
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
    echo json_encode([
        'authenticated' => false,
        'error'         => 'auth_module_missing'
    ]);
    exit;
}

MDO3_Auth::sendCorsHeaders();

try {
    $user = MDO3_Auth::getCurrentUser();

    if (!$user) {
        echo json_encode([
            'authenticated' => false,
            'user'          => null,
            'subscription'  => [
                'has_active'         => false,
                'plan_key'           => 'free',
                'status'             => 'none',
                'current_period_end' => null
            ],
            'permissions'   => [
                'is_alumni'              => false,
                'can_use_education'      => false,
                'can_use_tools'          => false,
                'can_use_community'      => false,
                'can_use_review_db'      => false,
                'can_select_alumni_plan' => false,
                'allowed_tools'          => []
            ]
        ]);
        exit;
    }

    $primarySub = $user['subscriptions'][0] ?? null;
    $periodEndStr = null;
    if ($primarySub && !empty($primarySub['current_period_end'])) {
        $periodEndStr = date('Y-m-d', (int)$primarySub['current_period_end']);
    }

    echo json_encode([
        'authenticated' => true,
        'user'          => [
            'id'        => (int)$user['id'],
            'email'     => $user['email'],
            'name'      => $user['name'] ?? '',
            'company'   => $user['company'] ?? '',
            'role'      => $user['role'] ?? 'user',
            'is_alumni' => !empty($user['is_alumni'])
        ],
        'subscription'  => [
            'has_active'         => !empty($user['permissions']['can_use_tools']),
            'plan_key'           => $primarySub['plan_tier'] ?? ($user['permissions']['in_program_period'] ? 'master_program' : 'free'),
            'target_tool'        => $primarySub['target_tool'] ?? ($user['permissions']['in_program_period'] ? 'all' : 'none'),
            'status'             => $primarySub['status'] ?? ($user['permissions']['can_use_tools'] ? 'active' : 'none'),
            'current_period_end' => $periodEndStr
        ],
        'permissions'   => $user['permissions']
    ]);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode([
        'authenticated' => false,
        'error'         => 'auth_check_failed'
    ]);
}
