-- Schéma complet unifié GameVault (MySQL / MariaDB — UTF8MB4)
-- Basé sur l'état de production (décembre 2026)

CREATE TABLE IF NOT EXISTS jeux (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source VARCHAR(64) NOT NULL,
  id_source VARCHAR(191) NOT NULL,
  titre VARCHAR(255) NOT NULL,
  date_sortie DATE NULL DEFAULT NULL,
  description TEXT NULL,
  image_url TEXT NULL,
  rarete VARCHAR(16) NOT NULL DEFAULT 'commun',
  prix_min BIGINT UNSIGNED NULL DEFAULT NULL,
  rang INT UNSIGNED NULL DEFAULT NULL,
  rarete_ord TINYINT UNSIGNED
    AS (FIELD(rarete, 'commun', 'peu_commun', 'rare', 'epique', 'legendaire', 'mythique', 'ethere') - 1) STORED,
  UNIQUE KEY uq_jeux_source (source, id_source),
  KEY idx_jeux_titre (titre),
  KEY idx_jeux_rarete_id (rarete, id),
  KEY idx_jeux_rarete_rang (rarete, rang),
  KEY idx_jeux_ord_titre (rarete_ord, titre, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS genres (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nom VARCHAR(100) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS jeu_genres (
  jeu_id BIGINT UNSIGNED NOT NULL,
  genre_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (jeu_id, genre_id),
  FOREIGN KEY (jeu_id) REFERENCES jeux(id),
  FOREIGN KEY (genre_id) REFERENCES genres(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS joueurs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  pseudo VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(190) NULL DEFAULT NULL,
  password_hash VARCHAR(255) NOT NULL,
  credits BIGINT UNSIGNED NOT NULL DEFAULT 300,
  starter_claimed TINYINT(1) NOT NULL DEFAULT 0,
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  boosters_gratuits INT UNSIGNED NOT NULL DEFAULT 1,
  boosters_maj TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_admin TINYINT(1) NOT NULL DEFAULT 0,
  banned TINYINT(1) NOT NULL DEFAULT 0,
  timeout_until DATETIME NULL DEFAULT NULL,
  ban_reason VARCHAR(255) NULL DEFAULT NULL,
  bio VARCHAR(160) NULL DEFAULT NULL,
  avatar_url VARCHAR(500) NULL DEFAULT NULL,
  avatar_frame VARCHAR(32) NOT NULL DEFAULT 'auto',
  titre VARCHAR(64) NULL DEFAULT NULL,
  pseudo_style VARCHAR(32) NOT NULL DEFAULT 'default',
  profile_theme VARCHAR(32) NOT NULL DEFAULT 'none',
  showcase_style VARCHAR(24) NOT NULL DEFAULT 'projecteur',
  showcase_ids VARCHAR(120) NULL DEFAULT NULL,
  privacy_profile VARCHAR(16) NOT NULL DEFAULT 'public',
  privacy_collection VARCHAR(16) NOT NULL DEFAULT 'public'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS collections (
  joueur_id BIGINT UNSIGNED NOT NULL,
  jeu_id BIGINT UNSIGNED NOT NULL,
  quantite INT UNSIGNED NOT NULL DEFAULT 1,
  ajoute_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (joueur_id, jeu_id),
  KEY idx_collections_joueur_date (joueur_id, ajoute_le),
  FOREIGN KEY (joueur_id) REFERENCES joueurs(id),
  FOREIGN KEY (jeu_id) REFERENCES jeux(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS joueur_succes (
  joueur_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(48) NOT NULL,
  debloque_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  recompense_reclamee TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (joueur_id, code),
  FOREIGN KEY (joueur_id) REFERENCES joueurs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
  jeu_id BIGINT UNSIGNED NULL DEFAULT NULL,
  quantite INT UNSIGNED NOT NULL DEFAULT 1,
  prix BIGINT UNSIGNED NOT NULL DEFAULT 0,
  taxe BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_history_vendeur (vendeur_id, cree_le),
  KEY idx_history_acheteur (acheteur_id, cree_le),
  FOREIGN KEY (vendeur_id) REFERENCES joueurs(id),
  FOREIGN KEY (acheteur_id) REFERENCES joueurs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS site_settings (
  cle VARCHAR(64) PRIMARY KEY,
  valeur VARCHAR(255) NOT NULL,
  maj_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO site_settings (cle, valeur) VALUES
  ('market_enabled', '0'),
  ('market_fee_pct', '5'),
  ('maintenance_mode', '0');

CREATE TABLE IF NOT EXISTS admin_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_id BIGINT UNSIGNED NOT NULL,
  action VARCHAR(64) NOT NULL,
  cible VARCHAR(120) NULL DEFAULT NULL,
  details TEXT NULL,
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_admin_logs_date (cree_le),
  FOREIGN KEY (admin_id) REFERENCES joueurs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cle CHAR(64) NOT NULL,
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_auth_cle_date (cle, cree_le)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
