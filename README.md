# GameVault

**GameVault** est une application web de collection de jeux vidéo sous forme de cartes (PHP / MySQL / HTML-CSS-JS sans framework), conçue pour fonctionner sur un hébergement mutualisé comme **InfinityFree**.

> **Avertissement :** Ce site est conçu exclusivement pour être exporté et déployé vers un hébergeur web via FTP / FTPS (ex. InfinityFree). **Aucun test n'est effectué en local sous Zorin OS (Linux) ou Windows** : le fonctionnement en environnement local n'est pas garanti.

## Fonctionnalités

- **Catalogue & Collection :** recherche par titre, filtre par genre, tri alphabétique ou par rareté, inspection détaillée des cartes et gestion des doublons.
- **Boosters animés :** pack de départ (5 cartes), boosters gratuits qui se rechargent dans le temps + boosters payants en crédits, ouverture par glisser-déchirer, révélation carte par carte et bilan final.
- **7 niveaux de rareté :** Commun (`62,974 %`), Peu commun (`25 %`), Rare (`10 %`), Épique (`1,5 %`), Légendaire (`0,45 %`), Mythique (`0,075 %`) et Éthéré (`0,001 %`), avec effets holographiques et auras dédiées.
- **Marché (Hôtel des ventes) :** ventes directes, enchères, échanges entre joueurs, historique des transactions et prix minimums configurables par rareté ou par carte.
- **Système de succès :** 48 succès répartis sur la collection, les raretés et les genres, avec récompenses en crédits réclamables individuellement ou en un clic.
- **Profil personnalisé & Vitrine :** inscription par email + pseudo + mot de passe, connexion par pseudo + mot de passe, bio, avatar et cadre d'avatar, titre, style de pseudo, thème de profil, vitrine jusqu'à 7 jeux (mode *Projecteur* ou *Classeur*), confidentialité Public / Privé et lien partageable (`?profil=Pseudo`).
- **Panel d'administration :** réservé aux comptes `is_admin = 1` — vue d'ensemble, journal des actions (`admin_logs`), gestion des joueurs (crédits, boosters, admin, timeout, ban/déban), gestion détaillée carte par carte des collections et des succès, gestion du catalogue et paramètres du site (maintenance, marché).

## Architecture du dépôt

```text
api/public/
  index.php          # API catalogue, collection, auth (register/login/logout), pack de départ
  booster.php        # Statut et ouverture de boosters
  carte.php          # Détails d'une carte
  succes.php         # Liste et réclamation des succès
  profile.php        # Lecture et personnalisation du profil + vitrine
  market.php         # API du marché (ventes, enchères, échanges, historique)
  admin.php          # API complète du panel d'administration
  bootstrap.php      # Initialisation commune (BDD, session, maintenance, ban/timeout)
  constants.php      # Constantes globales (raretés, succès, cosmétiques)
  tirage.php         # Tirages rapides par rang indexé
  config.example.php # Modèle de configuration MySQL (à copier en config.local.php)

docs/
  index.html         # Interface principale
  assets/            # Feuilles de style (style, booster, inspect, succes, profile, market, admin, legal) et scripts JS

database/mysql/
  schema.sql           # Schéma complet unifié (13 tables applicatives + auth_attempts)
  seed.sql             # Données d'exemple
  repartir_raretes.sql # Répartition des raretés sur le catalogue
  repartir_rangs.sql   # Recalcul des rangs par rareté pour les tirages rapides
```

## Installation & Base de données

1. Créer la base MySQL chez l'hébergeur et configurer `api/public/config.local.php` à partir de `api/public/config.example.php`.
2. Importer `database/mysql/schema.sql` dans **phpMyAdmin**.
3. Importer le catalogue de jeux, puis exécuter `database/mysql/repartir_raretes.sql` et `database/mysql/repartir_rangs.sql`.
4. Promouvoir un compte en administrateur :
   ```sql
   UPDATE joueurs SET is_admin = 1 WHERE pseudo = 'TonPseudo';
   ```

## Déploiement sur InfinityFree

**Ordre à respecter : SQL d'abord, déploiement ensuite.** Le workflow ne touche pas à la base.

Le fichier `api/public/config.local.php` n'est jamais déployé (secret) : crée-le une fois à la main dans `/htdocs/api/` sur InfinityFree (hôte `sqlXXX.infinityfree.com`, pas `localhost`). Le déploiement ne le supprime pas.

Le déploiement s'effectue via l'action GitHub **Déployer GameVault sur InfinityFree** (FTPS).

## Licence

Copyright © 2026 OnyxBlanc. Ce projet est distribué sous licence **GNU Affero General Public License v3.0 (AGPL-3.0)** — voir le fichier [LICENSE](./LICENSE).
