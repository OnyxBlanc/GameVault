-- Index de performance (à exécuter une seule fois dans phpMyAdmin)
ALTER TABLE jeux ADD INDEX idx_jeux_rarete_id (rarete, id);
ALTER TABLE jeux DROP INDEX idx_jeux_rarete;
ALTER TABLE collections ADD INDEX idx_collections_joueur_date (joueur_id, ajoute_le);
