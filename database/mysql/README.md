# Base de données MySQL / MariaDB — GameVault

Ce dossier contient le schéma unifié de la base de données ainsi que les scripts utilitaires.

## Fichiers

- **`schema.sql`** : schéma complet à jour (13 tables applicatives + `auth_attempts`, index de performance, colonne générée `rarete_ord` et paramètres par défaut dans `site_settings`).
- **`seed.sql`** : jeu de données d'exemple pour tester localement.
- **`repartir_raretes.sql`** : attribue les raretés sur l'ensemble du catalogue `jeux`.
- **`repartir_rangs.sql`** : recalcule la colonne `rang` par rareté (indispensable après un import massif de jeux pour les tirages rapides).

## Installation sur une base vierge

1. Importer `schema.sql` dans phpMyAdmin.
2. Importer le catalogue de jeux (ou `seed.sql` pour un test local).
3. Exécuter `repartir_raretes.sql` puis `repartir_rangs.sql`.
4. Promouvoir votre compte administrateur :
   ```sql
   UPDATE joueurs SET is_admin = 1 WHERE pseudo = 'TonPseudo';
   ```
