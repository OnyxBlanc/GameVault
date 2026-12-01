-- Prix minimum spécifique par carte (optionnel, prioritaire sur le prix min de sa rareté)
ALTER TABLE jeux ADD COLUMN prix_min BIGINT UNSIGNED NULL DEFAULT NULL;
