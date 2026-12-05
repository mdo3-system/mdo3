<?php
/**
 * scripts/migrate_entitlements_and_review_db.php
 *
 * mdo3 会員4権限 (entitlements) / Webhook冪等性 (webhook_events) / 審査情報DB (review_cases)
 * データベースマイグレーションスクリプト (既存データを壊さない完全冪等設計)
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

try {
    $pdo = MDO3_Auth::getPDO();
    echo "=== DB Migration Start (mdo3 4-Tier Entitlements & Review DB) ===\n\n";

    // 1. users テーブルへ is_alumni カラム追加
    echo "[1/5] Checking 'users.is_alumni' column...\n";
    $userCols = $pdo->query("SHOW COLUMNS FROM users")->fetchAll(PDO::FETCH_COLUMN);
    if (!in_array('is_alumni', $userCols, true)) {
        $pdo->exec("ALTER TABLE users ADD COLUMN is_alumni TINYINT(1) NOT NULL DEFAULT 0 AFTER status");
        echo "  + Added 'is_alumni' column to users.\n";
    } else {
        echo "  = 'is_alumni' column already exists.\n";
    }

    // 2. entitlements テーブル作成
    echo "[2/5] Ensuring 'entitlements' table...\n";
    $pdo->exec("CREATE TABLE IF NOT EXISTS entitlements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        entitlement_type VARCHAR(50) NOT NULL COMMENT 'education, tools_all, review_db',
        source VARCHAR(50) NOT NULL DEFAULT 'manual' COMMENT 'master_100k, master_500k, admin_grant',
        status ENUM('active', 'expired', 'revoked') NOT NULL DEFAULT 'active',
        starts_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ent_user (user_id),
        INDEX idx_ent_type_status (entitlement_type, status),
        INDEX idx_ent_expires (expires_at),
        CONSTRAINT fk_entitlements_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;");
    echo "  + 'entitlements' table ready.\n";

    // 3. webhook_events テーブル作成 (Stripe 二重通知防止)
    echo "[3/5] Ensuring 'webhook_events' table...\n";
    $pdo->exec("CREATE TABLE IF NOT EXISTS webhook_events (
        id INT AUTO_INCREMENT PRIMARY KEY,
        stripe_event_id VARCHAR(100) NOT NULL UNIQUE,
        event_type VARCHAR(100) NOT NULL,
        payload_summary TEXT NULL,
        processed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_webhook_type (event_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;");
    echo "  + 'webhook_events' table ready.\n";

    // 4. review_cases テーブル作成 (審査情報DB: ローカルLLM照合済み匿名化データ格納用)
    echo "[4/5] Ensuring 'review_cases' table...\n";
    $pdo->exec("CREATE TABLE IF NOT EXISTS review_cases (
        id INT AUTO_INCREMENT PRIMARY KEY,
        case_code VARCHAR(32) NOT NULL UNIQUE COMMENT '例: RC-0001',
        review_type VARCHAR(64) NOT NULL DEFAULT '確認申請（許容応力度計算）' COMMENT '確認申請 / 長期優良住宅技術的審査 等',
        agency_category VARCHAR(64) NULL COMMENT '民間指定確認検査機関 / 特定行政庁 等（匿名化区分）',
        building_use VARCHAR(64) NOT NULL DEFAULT '専用住宅',
        stories VARCHAR(32) NOT NULL DEFAULT '2階建て',
        structure_type VARCHAR(64) NOT NULL DEFAULT '木造軸組工法',
        part_category VARCHAR(64) NOT NULL COMMENT '基礎・地盤 / 横架材・柱 / 耐力壁 / 水平構面 / 荷重・外力 / その他',
        law_standard_period VARCHAR(100) NULL COMMENT '適用法令・基準時点（例: 2025年4月改正法・グレー本2025）',
        issue_summary TEXT NOT NULL COMMENT '審査指摘・補正依頼の要約（匿名化済）',
        technical_background TEXT NULL COMMENT '指摘の技術的背景',
        resolution_summary TEXT NOT NULL COMMENT '対応方法・補正回答内容（匿名化済）',
        learning_points TEXT NULL COMMENT '実務上の学習ポイント・再発防止チェック項目',
        needs_human_review TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1=手書き判読・人手照合待ち, 0=照合完了',
        is_published TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1=会員公開中, 0=非公開下書き',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_rc_publish (is_published, needs_human_review),
        INDEX idx_rc_part (part_category),
        INDEX idx_rc_stories (stories),
        INDEX idx_rc_type (review_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;");
    echo "  + 'review_cases' table ready.\n";

    // 5. review_access_logs テーブル作成 (大量取得検知・閲覧監査ログ)
    echo "[5/5] Ensuring 'review_access_logs' table...\n";
    $pdo->exec("CREATE TABLE IF NOT EXISTS review_access_logs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        action VARCHAR(32) NOT NULL COMMENT 'search, view, import',
        case_code VARCHAR(32) NULL,
        query_summary VARCHAR(255) NULL,
        ip_address VARCHAR(45) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ral_user_time (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;");
    echo "  + 'review_access_logs' table ready.\n";

    echo "\n=== Migration Completed Successfully! ===\n";
} catch (Exception $e) {
    fwrite(STDERR, "[MIGRATION ERROR] " . $e->getMessage() . "\n");
    exit(1);
}
