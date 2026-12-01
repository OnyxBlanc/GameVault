-- Performance 210 000 jeux — à exécuter UNE SEULE FOIS dans phpMyAdmin
-- AVANT de déployer la nouvelle version du PHP.
-- Ordre : 1) ce fichier  2) repartir_rangs.sql  3) déploiement FTP

-- 1) Rang de tirage dans chaque rareté (rempli par repartir_rangs.sql)
ALTER TABLE jeux ADD COLUMN rang INT UNSIGNED NULL DEFAULT NULL;
ALTER TABLE jeux ADD INDEX idx_jeux_rarete_rang (rarete, rang);

-- 2) Ordre de rareté calculé automatiquement par MariaDB, indexé pour le tri du catalogue
ALTER TABLE jeux
  ADD COLUMN rarete_ord TINYINT UNSIGNED
    AS (FIELD(rarete, 'commun', 'peu_commun', 'rare', 'epique', 'legendaire', 'mythique', 'ethere') - 1) STORED,
  ADD INDEX idx_jeux_ord_titre (rarete_ord, titre, id);

-- 3) Limitation des tentatives de connexion
CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cle CHAR(64) NOT NULL,
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_auth_cle_date (cle, cree_le)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
