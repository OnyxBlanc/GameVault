-- Ajout des amis (relations directionnelles, symétriques une fois acceptées)
CREATE TABLE IF NOT EXISTS amis (
  joueur_id BIGINT UNSIGNED NOT NULL,
  ami_id BIGINT UNSIGNED NOT NULL,
  statut ENUM('pending', 'accepted') NOT NULL DEFAULT 'pending',
  cree_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (joueur_id, ami_id),
  KEY idx_amis_ami_statut (ami_id, statut),
  FOREIGN KEY (joueur_id) REFERENCES joueurs(id) ON DELETE CASCADE,
  FOREIGN KEY (ami_id) REFERENCES joueurs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
