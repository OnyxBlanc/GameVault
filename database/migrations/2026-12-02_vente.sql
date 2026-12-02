ALTER TABLE market_listings ADD COLUMN expire_le DATETIME NULL;
ALTER TABLE market_auctions ADD COLUMN achat_immediat INT NULL;
INSERT IGNORE INTO site_settings (cle, valeur) VALUES ('market_deposit_pct', '2');
