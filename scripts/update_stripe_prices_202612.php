<?php
/**
 * scripts/update_stripe_prices_202612.php
 *
 * mdo3 料金改定 (2026-12-05) Stripe Price 発行 & 旧Priceアーカイブスクリプト
 * - 個別ツール: 490円 -> 980円/月
 * - 基本⑥パック: 980円/10,000円 -> 1,980円/月・19,800円/年
 * - カテゴリ別パック: 980円 -> 1,980円/月
 * - 全ツール使い放題(一般): 1,980円/19,800円 -> 3,980円/月・39,800円/年
 * - 全ツール使い放題(卒業生専用): 29,800円/年 [新設]
 * - AZ斜め壁 / 10万動画マスター / 5万スポットチケット: 据え置き
 */

$stripeSecretKey = getenv('STRIPE_SECRET_KEY');
if (!$stripeSecretKey) {
    $envPaths = [
        __DIR__ . '/../.env',
        '/home/mdo3/mdo3.com/public_html/app/.env',
        '/home/mdo3/mdo3.com/public_html/.env',
        dirname(__DIR__) . '/.env'
    ];
    foreach ($envPaths as $ep) {
        if (file_exists($ep)) {
            $lines = file($ep, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            foreach ($lines as $line) {
                if (strpos(trim($line), 'STRIPE_SECRET_KEY=') === 0) {
                    $stripeSecretKey = trim(substr(trim($line), strlen('STRIPE_SECRET_KEY=')));
                    break 2;
                }
            }
        }
    }
}
if (!$stripeSecretKey) {
    fwrite(STDERR, "Error: STRIPE_SECRET_KEY is not set.\n");
    exit(1);
}

function stripeApi($endpoint, $method = 'GET', $data = []) {
    global $stripeSecretKey;
    $ch = curl_init('https://api.stripe.com/v1/' . $endpoint);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_USERPWD, $stripeSecretKey . ':');
    if ($method === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($data));
    }
    $res = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['status' => $httpCode, 'data' => json_decode($res, true)];
}

// 更新対象のProductとPrice定義
$targets = [
    [
        'product_id'  => 'prod_VJja1k2YWNc4fk',
        'description' => '必要な計算ツールを1件選択して利用できる個別月額プラン (980円/月)',
        'old_prices'  => ['price_1ULtvs7zvNn4YIGPlOtkIqn9'],
        'prices'      => [
            [
                'key'         => 'individual_monthly',
                'unit_amount' => 980,
                'interval'    => 'month',
                'nickname'    => 'ツール個別 月額980円'
            ]
        ]
    ],
    [
        'product_id'  => 'prod_VMdCpGkA8MPngh',
        'description' => '木造実務の最頻出6大ツール（Z低減係数・めり込み・人通口補強・屋根直貼り・屋根垂木・合板床）が使い放題 (1,980円/月, 19,800円/年)',
        'old_prices'  => ['price_1ULtvt7zvNn4YIGPMp25n3eH', 'price_1ULtvt7zvNn4YIGPL92CN0dy'],
        'prices'      => [
            [
                'key'         => 'core_pack_monthly',
                'unit_amount' => 1980,
                'interval'    => 'month',
                'nickname'    => '基本⑥ツールパック 月額1,980円'
            ],
            [
                'key'         => 'core_pack_annual',
                'unit_amount' => 19800,
                'interval'    => 'year',
                'nickname'    => '基本⑥ツールパック 年額19,800円 (実質約2ヶ月お得)'
            ]
        ]
    ],
    [
        'product_id'  => 'prod_VJjaEKES7KM058',
        'description' => '基礎・擁壁、木造軸組、水平構面など特定カテゴリのツールが使い放題 (1,980円/月)',
        'old_prices'  => ['price_1ULtvu7zvNn4YIGPzHqWQG0T'],
        'prices'      => [
            [
                'key'         => 'category_monthly',
                'unit_amount' => 1980,
                'interval'    => 'month',
                'nickname'    => 'カテゴリ別パック 月額1,980円'
            ]
        ]
    ],
    [
        'product_id'  => 'prod_VJja7rOid3RbLX',
        'description' => '全専門構造計算ツール＋今後追加される新ツールが完全使い放題のプロフェッショナルプラン (一般3,980円/月・39,800円/年、卒業生専用29,800円/年)',
        'old_prices'  => ['price_1ULtvu7zvNn4YIGP1ET3658r', 'price_1ULtvv7zvNn4YIGPSozGUlfi'],
        'prices'      => [
            [
                'key'         => 'all_access_monthly',
                'unit_amount' => 3980,
                'interval'    => 'month',
                'nickname'    => '全ツール使い放題 月額3,980円'
            ],
            [
                'key'         => 'all_access_annual',
                'unit_amount' => 39800,
                'interval'    => 'year',
                'nickname'    => '全ツール使い放題 年額39,800円 (実質2ヶ月分無料)'
            ],
            [
                'key'         => 'alumni_all_access_annual',
                'unit_amount' => 29800,
                'interval'    => 'year',
                'nickname'    => '全ツール使い放題 卒業生専用年額29,800円 (審査情報DB継続権付)',
                'alumni_only' => true
            ]
        ]
    ]
];

$newPlans = [];

foreach ($targets as $t) {
    $pid = $t['product_id'];
    // Product説明文の更新
    stripeApi("products/{$pid}", 'POST', ['description' => $t['description']]);

    // 既存Price一覧を取得（アーカイブされたものも含めて同じ金額・同じinterval・同じkeyがないか確認、activeなもの優先）
    $prList = stripeApi("prices?product={$pid}&active=true&limit=30")['data']['data'] ?? [];

    foreach ($t['prices'] as $pr) {
        $foundId = null;
        foreach ($prList as $ep) {
            $metaKey = $ep['metadata']['key'] ?? '';
            if ((int)$ep['unit_amount'] === $pr['unit_amount'] &&
                ($ep['recurring']['interval'] ?? '') === $pr['interval']) {
                // alumni_only と一般を念のため区別（金額が違うので衝突しないが安全のため）
                $foundId = $ep['id'];
                break;
            }
        }

        if (!$foundId) {
            $res = stripeApi('prices', 'POST', [
                'product'             => $pid,
                'unit_amount'         => $pr['unit_amount'],
                'currency'            => 'jpy',
                'recurring[interval]' => $pr['interval'],
                'nickname'            => $pr['nickname'],
                'metadata'            => [
                    'key'         => $pr['key'],
                    'alumni_only' => !empty($pr['alumni_only']) ? '1' : '0'
                ]
            ]);
            if ($res['status'] !== 200) {
                fwrite(STDERR, "Failed creating price {$pr['key']}: " . json_encode($res['data']) . "\n");
                exit(1);
            }
            $foundId = $res['data']['id'];
        }

        $entry = [
            'product_id' => $pid,
            'price_id'   => $foundId,
            'amount'     => $pr['unit_amount'],
            'interval'   => $pr['interval'],
            'nickname'   => $pr['nickname'],
        ];
        if (!empty($pr['alumni_only'])) {
            $entry['alumni_only'] = true;
        }
        $newPlans[$pr['key']] = $entry;
    }

    // 旧価格をアーカイブ (active=false)
    foreach ($t['old_prices'] as $oldPriceId) {
        stripeApi("prices/{$oldPriceId}", 'POST', ['active' => 'false']);
    }
}

// 据え置きプランをマージ
$newPlans['az_monthly'] = [
    'product_id' => 'prod_VJohqODBX6ohE7',
    'price_id'   => 'price_1ULzMQ7zvNn4YIGPrKdzVei5',
    'amount'     => 19800,
    'interval'   => 'month',
    'nickname'   => 'AZ斜め壁 月額19,800円 (サポートQ&A付)',
];
$newPlans['az_annual'] = [
    'product_id' => 'prod_VJohqODBX6ohE7',
    'price_id'   => 'price_1ULzMQ7zvNn4YIGPkSmhZGo2',
    'amount'     => 98000,
    'interval'   => 'year',
    'nickname'   => 'AZ斜め壁 年額98,000円 (サポートQ&A付)',
];
$newPlans['master_video_annual'] = [
    'product_id'  => 'prod_VbmekBMlZGnRXu',
    'price_id'    => 'price_1UaZ4m7zvNn4YIGPns767AAZ',
    'payment_url' => 'https://buy.stripe.com/7sY14h18H7jm15mcak5gc00',
    'amount'      => 100000,
    'interval'    => 'year',
    'nickname'    => '動画マスター＆受講生コミュニティ 年額100,000円',
];
$newPlans['master_ticket_spot'] = [
    'product_id'  => 'prod_VbmezwbPzXXJ5N',
    'price_id'    => 'price_1UaZ4n7zvNn4YIGPAf0NtpDo',
    'payment_url' => 'https://buy.stripe.com/fZu3cpbNl5beg0g7U45gc01',
    'amount'      => 50000,
    'interval'    => 'one_time',
    'nickname'    => '案件スポット質疑チケット 1案件50,000円',
];

echo json_encode($newPlans, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n";
