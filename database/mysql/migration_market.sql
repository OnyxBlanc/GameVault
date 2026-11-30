-- Tables du Marché (Hôtel des ventes) — à exécuter une seule fois dans phpMyAdmin

CREATE TABLE IF NOT EXISTS market_listings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  vendeur_id BIGINT UNSIGNED NOT NULL,
  jeu_id BIGINT UNSIGNED NOT NULL,
  quantite INT UNSIGNED NOT NULL DEFAULT 1,
  prix_unitaire BIGINT UNSIGNED NOT NULL,
  statut ENUM('active', 'sold', 'cancelled') NOT NULL DEFAULT 'active',
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_listings_statut_date (statut, cree_le),
  KEY idx_listings_statut_jeu_prix (statut, jeu_id, prix_unitaire),
  KEY idx_listings_vendeur (vendeur_id, statut),
  FOREIGN KEY (vendeur_id) REFERENCES joueurs(id),
  FOREIGN KEY (jeu_id) REFERENCES jeux(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS market_auctions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  vendeur_id BIGINT UNSIGNED NOT NULL,
  jeu_id BIGINT UNSIGNED NOT NULL,
  prix_depart BIGINT UNSIGNED NOT NULL,
  prix_actuel BIGINT UNSIGNED NOT NULL,
  meilleur_encherisseur_id BIGINT UNSIGNED NULL DEFAULT NULL,
  fin_le DATETIME NOT NULL,
  statut ENUM('active', 'settled', 'cancelled') NOT NULL DEFAULT 'active',
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_auctions_statut_fin (statut, fin_le),
  KEY idx_auctions_vendeur (vendeur_id, statut),
  FOREIGN KEY (vendeur_id) REFERENCES joueurs(id),
  FOREIGN KEY (jeu_id) REFERENCES jeux(id),
  FOREIGN KEY (meilleur_encherisseur_id) REFERENCES joueurs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS market_trades (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  proposeur_id BIGINT UNSIGNED NOT NULL,
  destinataire_id BIGINT UNSIGNED NOT NULL,
  credits_offerts BIGINT UNSIGNED NOT NULL DEFAULT 0,
  credits_demandes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  statut ENUM('pending', 'accepted', 'declined', 'cancelled') NOT NULL DEFAULT 'pending',
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_trades_dest (destinataire_id, statut),
  KEY idx_trades_prop (proposeur_id, statut),
  FOREIGN KEY (proposeur_id) REFERENCES joueurs(id),
  FOREIGN KEY (destinataire_id) REFERENCES joueurs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS market_trade_items (
  trade_id BIGINT UNSIGNED NOT NULL,
  cote ENUM('offer', 'request') NOT NULL,
  jeu_id BIGINT UNSIGNED NOT NULL,
  quantite INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (trade_id, cote, jeu_id),
  FOREIGN KEY (trade_id) REFERENCES market_trades(id) ON DELETE CASCADE,
  FOREIGN KEY (jeu_id) REFERENCES jeux(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS market_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  type ENUM('sale', 'auction', 'trade') NOT NULL,
  vendeur_id BIGINT UNSIGNED NOT NULL,
  acheteur_id BIGINT UNSIGNED NOT NULL,
  jeu_id BIGINT UNSIGNED NULL,
  quantite INT UNSIGNED NOT NULL DEFAULT 1,
  prix BIGINT UNSIGNED NOT NULL DEFAULT 0,
  taxe BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_history_vendeur (vendeur_id, cree_le),
  KEY idx_history_acheteur (acheteur_id, cree_le),
  FOREIGN KEY (vendeur_id) REFERENCES joueurs(id),
  FOREIGN KEY (acheteur_id) REFERENCES joueurs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
