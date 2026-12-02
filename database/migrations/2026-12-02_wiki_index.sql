-- Accélère le calcul de la cote et des volumes par jeu
ALTER TABLE market_history ADD KEY idx_history_jeu (jeu_id, type, cree_le);
