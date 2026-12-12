-- Ahsan FX MySQL 8 Initial Schema Migration

CREATE TABLE `roles` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(32) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `roles_name_key`(`name`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `users` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(120) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role_id` INT NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
  `email_verified` BOOLEAN NOT NULL DEFAULT false,
  `last_login_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `users_email_key`(`email`),
  INDEX `users_role_id_idx`(`role_id`),
  INDEX `users_status_idx`(`status`),
  PRIMARY KEY (`id`),
  CONSTRAINT `users_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `user_sessions` (
  `id` VARCHAR(64) NOT NULL,
  `user_id` INT NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `csrf_token` VARCHAR(128) NOT NULL,
  `ip_address` VARCHAR(64) NULL,
  `user_agent` VARCHAR(255) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `user_sessions_token_hash_key`(`token_hash`),
  INDEX `user_sessions_user_id_idx`(`user_id`),
  INDEX `user_sessions_expires_at_idx`(`expires_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `user_sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `email_verifications` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `used_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `email_verifications_token_hash_key`(`token_hash`),
  INDEX `email_verifications_user_id_idx`(`user_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `email_verifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `password_resets` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `used_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `password_resets_token_hash_key`(`token_hash`),
  INDEX `password_resets_user_id_idx`(`user_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `password_resets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `forex_instruments` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `symbol` VARCHAR(20) NOT NULL,
  `base_currency` VARCHAR(10) NOT NULL,
  `quote_currency` VARCHAR(10) NOT NULL,
  `pip_size` DOUBLE NOT NULL,
  `digits` INT NOT NULL DEFAULT 5,
  `category` VARCHAR(32) NOT NULL DEFAULT 'MAJOR',
  `is_enabled` BOOLEAN NOT NULL DEFAULT true,
  `supports_1s` BOOLEAN NOT NULL DEFAULT false,
  `supports_5s` BOOLEAN NOT NULL DEFAULT false,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `forex_instruments_symbol_key`(`symbol`),
  INDEX `forex_instruments_is_enabled_idx`(`is_enabled`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `market_quotes` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `instrument_id` INT NOT NULL,
  `provider` VARCHAR(40) NOT NULL,
  `bid` DOUBLE NULL,
  `ask` DOUBLE NULL,
  `mid` DOUBLE NOT NULL,
  `spread_pips` DOUBLE NULL,
  `daily_change` DOUBLE NULL,
  `daily_change_pct` DOUBLE NULL,
  `provider_timestamp` DATETIME(3) NOT NULL,
  `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `is_stale` BOOLEAN NOT NULL DEFAULT false,
  INDEX `market_quotes_instrument_id_provider_timestamp_idx`(`instrument_id`, `provider_timestamp`),
  PRIMARY KEY (`id`),
  CONSTRAINT `market_quotes_instrument_id_fkey` FOREIGN KEY (`instrument_id`) REFERENCES `forex_instruments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `market_candles` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `instrument_id` INT NOT NULL,
  `timeframe` VARCHAR(10) NOT NULL,
  `provider` VARCHAR(40) NOT NULL,
  `timestamp` DATETIME(3) NOT NULL,
  `open` DOUBLE NOT NULL,
  `high` DOUBLE NOT NULL,
  `low` DOUBLE NOT NULL,
  `close` DOUBLE NOT NULL,
  `volume` DOUBLE NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `market_candles_instrument_id_timeframe_timestamp_key`(`instrument_id`, `timeframe`, `timestamp`),
  INDEX `market_candles_instrument_id_timeframe_timestamp_idx`(`instrument_id`, `timeframe`, `timestamp`),
  PRIMARY KEY (`id`),
  CONSTRAINT `market_candles_instrument_id_fkey` FOREIGN KEY (`instrument_id`) REFERENCES `forex_instruments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `technical_indicators` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `instrument_id` INT NOT NULL,
  `timeframe` VARCHAR(10) NOT NULL,
  `timestamp` DATETIME(3) NOT NULL,
  `rsi_14` DOUBLE NULL,
  `macd_line` DOUBLE NULL,
  `macd_signal` DOUBLE NULL,
  `macd_histogram` DOUBLE NULL,
  `ema_9` DOUBLE NULL,
  `ema_20` DOUBLE NULL,
  `ema_50` DOUBLE NULL,
  `ema_100` DOUBLE NULL,
  `ema_200` DOUBLE NULL,
  `sma_20` DOUBLE NULL,
  `bb_upper` DOUBLE NULL,
  `bb_middle` DOUBLE NULL,
  `bb_lower` DOUBLE NULL,
  `atr_14` DOUBLE NULL,
  `adx_14` DOUBLE NULL,
  `stoch_k` DOUBLE NULL,
  `stoch_d` DOUBLE NULL,
  `pivot_point` DOUBLE NULL,
  `support_1` DOUBLE NULL,
  `resistance_1` DOUBLE NULL,
  `volatility_pct` DOUBLE NULL,
  `pattern_detected` VARCHAR(120) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `technical_indicators_instrument_id_timeframe_timestamp_idx`(`instrument_id`, `timeframe`, `timestamp`),
  PRIMARY KEY (`id`),
  CONSTRAINT `technical_indicators_instrument_id_fkey` FOREIGN KEY (`instrument_id`) REFERENCES `forex_instruments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `strategy_versions` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `version_code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `description` TEXT NOT NULL,
  `config_json` TEXT NOT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `strategy_versions_version_code_key`(`version_code`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `analysis_evaluations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `instrument_id` INT NOT NULL,
  `strategy_version_id` INT NOT NULL,
  `timeframe` VARCHAR(10) NOT NULL,
  `classification` VARCHAR(40) NOT NULL,
  `analytical_score` DOUBLE NOT NULL,
  `confidence_label` VARCHAR(40) NOT NULL,
  `market_condition` VARCHAR(60) NOT NULL,
  `trend_1m` VARCHAR(20) NOT NULL,
  `trend_5m` VARCHAR(20) NOT NULL,
  `trend_15m` VARCHAR(20) NOT NULL,
  `trend_30m` VARCHAR(20) NOT NULL,
  `trend_1h` VARCHAR(20) NOT NULL,
  `trend_4h` VARCHAR(20) NOT NULL,
  `trend_1d` VARCHAR(20) NOT NULL,
  `timeframe_agreement_pct` DOUBLE NOT NULL,
  `data_freshness_ms` INT NOT NULL,
  `provider_timestamp` DATETIME(3) NULL,
  `evaluated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NULL,
  `horizon_seconds` INT NOT NULL DEFAULT 300,
  `validity_note` VARCHAR(255) NOT NULL,
  `reference_price` DOUBLE NULL,
  `outcome_evaluated` BOOLEAN NOT NULL DEFAULT false,
  `outcome_correct` BOOLEAN NULL,
  `actual_return_pips` DOUBLE NULL,
  `net_return_pips_after_spread` DOUBLE NULL,
  INDEX `analysis_evaluations_instrument_id_evaluated_at_idx`(`instrument_id`, `evaluated_at`),
  INDEX `analysis_evaluations_classification_idx`(`classification`),
  INDEX `analysis_evaluations_timeframe_idx`(`timeframe`),
  INDEX `analysis_evaluations_outcome_evaluated_expires_at_idx`(`outcome_evaluated`, `expires_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `analysis_evaluations_instrument_id_fkey` FOREIGN KEY (`instrument_id`) REFERENCES `forex_instruments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `analysis_evaluations_strategy_version_id_fkey` FOREIGN KEY (`strategy_version_id`) REFERENCES `strategy_versions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `evaluation_evidence` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `evaluation_id` INT NOT NULL,
  `type` VARCHAR(20) NOT NULL,
  `indicator_group` VARCHAR(60) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `weight` DOUBLE NOT NULL,
  INDEX `evaluation_evidence_evaluation_id_idx`(`evaluation_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `evaluation_evidence_evaluation_id_fkey` FOREIGN KEY (`evaluation_id`) REFERENCES `analysis_evaluations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `historical_performance` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `strategy_version_id` INT NOT NULL,
  `instrument_id` INT NOT NULL,
  `timeframe` VARCHAR(10) NOT NULL,
  `sample_size` INT NOT NULL,
  `directional_accuracy` DOUBLE NOT NULL,
  `precision_score` DOUBLE NOT NULL,
  `recall_score` DOUBLE NOT NULL,
  `false_positive_rate` DOUBLE NOT NULL,
  `max_drawdown_pips` DOUBLE NOT NULL,
  `net_return_pips` DOUBLE NOT NULL,
  `avg_spread_pips` DOUBLE NOT NULL,
  `calculated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `historical_performance_strategy_version_id_instrument_id_tim_idx`(`strategy_version_id`, `instrument_id`, `timeframe`),
  PRIMARY KEY (`id`),
  CONSTRAINT `historical_performance_strategy_version_id_fkey` FOREIGN KEY (`strategy_version_id`) REFERENCES `strategy_versions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `historical_performance_instrument_id_fkey` FOREIGN KEY (`instrument_id`) REFERENCES `forex_instruments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `watchlists` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `watchlists_user_id_idx`(`user_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `watchlists_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `watchlist_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `watchlist_id` INT NOT NULL,
  `instrument_id` INT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `watchlist_items_watchlist_id_instrument_id_key`(`watchlist_id`, `instrument_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `watchlist_items_watchlist_id_fkey` FOREIGN KEY (`watchlist_id`) REFERENCES `watchlists`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `watchlist_items_instrument_id_fkey` FOREIGN KEY (`instrument_id`) REFERENCES `forex_instruments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `provider_settings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `provider_code` VARCHAR(40) NOT NULL,
  `display_name` VARCHAR(80) NOT NULL,
  `is_enabled` BOOLEAN NOT NULL DEFAULT false,
  `is_active` BOOLEAN NOT NULL DEFAULT false,
  `encrypted_api_key` TEXT NULL,
  `base_url` VARCHAR(255) NOT NULL,
  `ws_url` VARCHAR(255) NULL,
  `rate_limit_per_min` INT NOT NULL DEFAULT 60,
  `last_health_check_at` DATETIME(3) NULL,
  `health_status` VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
  `last_error` TEXT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `provider_settings_provider_code_key`(`provider_code`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `system_settings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `key` VARCHAR(80) NOT NULL,
  `value` TEXT NOT NULL,
  `description` VARCHAR(255) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `system_settings_key_key`(`key`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `audit_logs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NULL,
  `action` VARCHAR(80) NOT NULL,
  `target_type` VARCHAR(60) NOT NULL,
  `target_id` VARCHAR(64) NULL,
  `details_json` TEXT NULL,
  `ip_address` VARCHAR(64) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `audit_logs_user_id_created_at_idx`(`user_id`, `created_at`),
  INDEX `audit_logs_action_idx`(`action`),
  PRIMARY KEY (`id`),
  CONSTRAINT `audit_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `notifications` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `type` VARCHAR(32) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `message` VARCHAR(500) NOT NULL,
  `is_read` BOOLEAN NOT NULL DEFAULT false,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `notifications_user_id_is_read_idx`(`user_id`, `is_read`),
  PRIMARY KEY (`id`),
  CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
