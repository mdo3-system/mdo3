<?php
/**
 * config/stripe_plans.php
 * 
 * mdo3 構造計算ツール群 確定新料金プラン Stripe Price ID 設定 (2026-12-05 全面改定)
 * - 個別ツール: 月額980円
 * - 基本⑥ツールパック: 月額1,980円 / 年額19,800円
 * - カテゴリ別パック: 月額1,980円
 * - 全ツール使い放題 (一般): 月額3,980円 / 年額39,800円
 * - 全ツール使い放題 (卒業生専用): 年額29,800円 (alumni_only)
 * - AZ斜め壁CAD: 月額19,800円 / 年額98,000円 (据え置き)
 * - 実務マスタープログラム: 動画年額100,000円 / スポット質疑50,000円 (据え置き)
 */

return array (
  'individual_monthly' => 
  array (
    'product_id' => 'prod_VJja1k2YWNc4fk',
    'price_id' => 'price_1UJ6727zvNn4YIGPcDJwPgcj',
    'amount' => 980,
    'interval' => 'month',
    'nickname' => 'ツール個別 月額980円',
  ),
  'core_pack_monthly' => 
  array (
    'product_id' => 'prod_VMdCpGkA8MPngh',
    'price_id' => 'price_1UjEvT7zvNn4YIGPk3DD3ebC',
    'amount' => 1980,
    'interval' => 'month',
    'nickname' => '基本⑥ツールパック 月額1,980円',
  ),
  'core_pack_annual' => 
  array (
    'product_id' => 'prod_VMdCpGkA8MPngh',
    'price_id' => 'price_1UjEvT7zvNn4YIGPvSh8zVjn',
    'amount' => 19800,
    'interval' => 'year',
    'nickname' => '基本⑥ツールパック 年額19,800円 (実質約2ヶ月お得)',
  ),
  'category_monthly' => 
  array (
    'product_id' => 'prod_VJjaEKES7KM058',
    'price_id' => 'price_1UJ6737zvNn4YIGPmHGlOdlw',
    'amount' => 1980,
    'interval' => 'month',
    'nickname' => 'カテゴリ別パック 月額1,980円',
  ),
  'all_access_monthly' => 
  array (
    'product_id' => 'prod_VJja7rOid3RbLX',
    'price_id' => 'price_1UJ6737zvNn4YIGPJGIAemxf',
    'amount' => 3980,
    'interval' => 'month',
    'nickname' => '全ツール使い放題 月額3,980円',
  ),
  'all_access_annual' => 
  array (
    'product_id' => 'prod_VJja7rOid3RbLX',
    'price_id' => 'price_1UJ6747zvNn4YIGPt6vEmmpD',
    'amount' => 39800,
    'interval' => 'year',
    'nickname' => '全ツール使い放題 年額39,800円 (実質2ヶ月分無料)',
  ),
  'alumni_all_access_annual' => 
  array (
    'product_id' => 'prod_VJja7rOid3RbLX',
    'price_id' => 'price_1UjEvV7zvNn4YIGPYXQBA9H6',
    'amount' => 29800,
    'interval' => 'year',
    'nickname' => '全ツール使い放題 卒業生専用年額29,800円 (審査情報DB継続権付)',
    'alumni_only' => true,
  ),
  'az_monthly' => 
  array (
    'product_id' => 'prod_VJohqODBX6ohE7',
    'price_id' => 'price_1ULzMQ7zvNn4YIGPrKdzVei5',
    'amount' => 19800,
    'interval' => 'month',
    'nickname' => 'AZ斜め壁 月額19,800円 (サポートQ&A付)',
  ),
  'az_annual' => 
  array (
    'product_id' => 'prod_VJohqODBX6ohE7',
    'price_id' => 'price_1ULzMQ7zvNn4YIGPkSmhZGo2',
    'amount' => 98000,
    'interval' => 'year',
    'nickname' => 'AZ斜め壁 年額98,000円 (サポートQ&A付)',
  ),
  'master_video_annual' => 
  array (
    'product_id' => 'prod_VbmekBMlZGnRXu',
    'price_id' => 'price_1UaZ4m7zvNn4YIGPns767AAZ',
    'payment_url' => 'https://buy.stripe.com/7sY14h18H7jm15mcak5gc00',
    'amount' => 100000,
    'interval' => 'year',
    'nickname' => '動画マスター＆受講生コミュニティ 年額100,000円',
  ),
  'master_ticket_spot' => 
  array (
    'product_id' => 'prod_VbmezwbPzXXJ5N',
    'price_id' => 'price_1UaZ4n7zvNn4YIGPAf0NtpDo',
    'payment_url' => 'https://buy.stripe.com/fZu3cpbNl5beg0g7U45gc01',
    'amount' => 50000,
    'interval' => 'one_time',
    'nickname' => '案件スポット質疑チケット 1案件50,000円',
  ),
);
