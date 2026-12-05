<?php
/**
 * public/api/create_checkout_session.php
 * 
 * mdo3 Stripe Checkout Session 作成 API
 * - ドメイン共通クッキー (mdo3_session_token) による認証チェック
 * - 新料金体系対応:
 *   - 個別ツール: 980円/月
 *   - 基本⑥パック: 1,980円/月, 19,800円/年
 *   - カテゴリ別パック: 1,980円/月
 *   - 全ツール使い放題(一般): 3,980円/月, 39,800円/年
 *   - 全ツール使い放題(卒業生専用): 29,800円/年 (卒業生資格サーバー側強制検証)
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

$planPaths = [
    __DIR__ . '/../config/stripe_plans.php',
    __DIR__ . '/../../config/stripe_plans.php'
];
$stripePlans = [];
foreach ($planPaths as $pp) {
    if (file_exists($pp)) {
        $stripePlans = require $pp;
        break;
    }
}

MDO3_Auth::sendCorsHeaders();

$stripeSecretKey = getenv('STRIPE_SECRET_KEY');
if (!$stripeSecretKey) {
    $envCandidates = [
        __DIR__ . '/../../.env',
        __DIR__ . '/../.env',
        '/home/mdo3/mdo3.com/public_html/app/.env'
    ];
    foreach ($envCandidates as $ec) {
        if (file_exists($ec)) {
            $env = @parse_ini_file($ec);
            if (!empty($env['STRIPE_SECRET_KEY'])) {
                $stripeSecretKey = $env['STRIPE_SECRET_KEY'];
                break;
            }
        }
    }
}

// ログインユーザーの取得
$currentUser = MDO3_Auth::getCurrentUser();

if (!$currentUser) {
    echo json_encode([
        'success'      => false,
        'error'        => 'unauthorized',
        'message'      => 'お申込みにはログインが必要です。ログイン後に再度お試しください。',
        'redirect_url' => 'https://app.mdo3.com/login'
    ]);
    exit;
}

$planKey = $_GET['plan'] ?? $_POST['plan'] ?? 'all_access_monthly';
$targetTool = $_GET['tool'] ?? $_POST['tool'] ?? 'all';

if (strpos($planKey, 'core_pack_') === 0 && $targetTool === 'all') {
    $targetTool = 'core_pack';
} elseif (strpos($planKey, 'az_') === 0) {
    $targetTool = 'az';
}

if (!isset($stripePlans[$planKey])) {
    echo json_encode([
        'success' => false,
        'error'   => 'invalid_plan',
        'message' => '指定された料金プランが存在しません。'
    ]);
    exit;
}

$targetPlan = $stripePlans[$planKey];

// 【重要】卒業生専用プラン (29,800円/年) の資格強制チェック
if (!empty($targetPlan['alumni_only'])) {
    $canSelectAlumni = !empty($currentUser['permissions']['can_select_alumni_plan']);
    if (!$canSelectAlumni) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'error'   => 'alumni_only',
            'message' => '卒業生専用プラン（年額29,800円）は、実務マスタープログラム（10万円・50万円）の受講生・卒業生アカウント限定です。一般会員様は通常プランをお選びください。'
        ]);
        exit;
    }
}

try {
    $ch = curl_init('https://api.stripe.com/v1/checkout/sessions');
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_USERPWD, $stripeSecretKey . ':');
    curl_setopt($ch, CURLOPT_POST, true);

    $isAz = ($targetTool === 'az' || strpos($planKey, 'az_') === 0);
    $isMaster = ($planKey === 'master_video_annual' || $planKey === 'master_ticket_spot');
    if ($isAz) {
        $successUrl = 'https://az.mdo3.com/?session_id={CHECKOUT_SESSION_ID}&payment=success';
        $cancelUrl  = 'https://az.mdo3.com/';
    } elseif ($isMaster) {
        $successUrl = 'https://mdo3.com/master_dashboard.html?session_id={CHECKOUT_SESSION_ID}&payment=success';
        $cancelUrl  = 'https://mdo3.com/master-program.html';
    } else {
        $successUrl = 'https://app.mdo3.com/portal.php?session_id={CHECKOUT_SESSION_ID}&payment=success';
        $cancelUrl  = 'https://mdo3.com/#pricingPlans';
    }

    $checkoutMode = (($targetPlan['interval'] ?? 'month') === 'one_time') ? 'payment' : 'subscription';

    $postData = [
        'mode'                    => $checkoutMode,
        'customer_email'          => $currentUser['email'],
        'client_reference_id'     => (string)$currentUser['id'],
        'success_url'             => $successUrl,
        'cancel_url'              => $cancelUrl,
        'line_items[0][price]'    => $targetPlan['price_id'],
        'line_items[0][quantity]' => 1,
        'payment_method_types[0]' => 'card',
        'payment_method_types[1]' => 'customer_balance',
        'payment_method_options[customer_balance][funding_type]' => 'bank_transfer',
        'payment_method_options[customer_balance][bank_transfer][type]' => 'jp_bank_transfer',
        'metadata[user_id]'       => (string)$currentUser['id'],
        'metadata[plan_key]'      => $planKey,
        'metadata[target_tool]'   => $targetTool
    ];

    curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($postData));
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    $resData = json_decode($response, true);

    if ($httpCode === 200 && isset($resData['url'])) {
        echo json_encode([
            'success'    => true,
            'url'        => $resData['url'],
            'session_id' => $resData['id']
        ]);
    } else {
        echo json_encode([
            'success' => false,
            'error'   => 'stripe_error',
            'message' => $resData['error']['message'] ?? 'Stripe決済セッションの発行に失敗しました。'
        ]);
    }
} catch (Exception $e) {
    echo json_encode([
        'success' => false,
        'error'   => 'server_error',
        'message' => $e->getMessage()
    ]);
}
