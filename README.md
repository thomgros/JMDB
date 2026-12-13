# JMDB — Julia Movie Data Base 🎬💗

Le journal de films de Julia : comme Letterboxd, mais sans le côté réseau social.
C'est une application web (PWA) qu'on installe sur l'iPhone depuis Safari.

## Ce qu'elle sait faire

- **Chercher n'importe quel film** (affiches, résumé, réalisateur, casting, films similaires), avec les données TMDB en français
- **Vu / J'aime / À voir** en un geste, et une **note de ½ à 5 étoiles**
- **Journal** : date de visionnage, note, coup de cœur, « revu », critique (avec option spoiler), tags
- **Listes** perso, classées ou non, avec la progression « vu X sur Y »
- **À voir** (watchlist) avec un bouton « Qu'est-ce qu'on regarde ce soir ? » qui tire un film au hasard
- **Pile ou face** : deux films côte à côte, une pièce qui tourne, un gagnant pour ce soir
- **Recherche de réalisateurs et d'acteurs** avec toute leur filmographie (et « tu en as vu X sur Y »)
- **Date de visionnage** pré-remplie à aujourd'hui, modifiable avec le calendrier de l'iPhone
- **Profil** : Top 4 des films préférés, activité récente, répartition des notes
- **Statistiques** par année : films par mois, heures, genres, décennies, réalisateurs et acteurs les plus vus
- Ajout manuel d'un film introuvable (avec photo pour l'affiche)
- **Sauvegarde / restauration** dans un fichier (Fichiers, iCloud Drive…)
- Fonctionne hors ligne pour tout ce qui est déjà enregistré

Les films de Julia sont enregistrés **sur son compte** (Firebase) : ils ne se perdent pas si elle supprime l'appli, vide Safari ou change d'iPhone. L'appli marche aussi hors connexion et se synchronise au retour du réseau.

## Compte, mot de passe et Face ID

- Julia se connecte avec **son email et son mot de passe** (Firebase Authentication).
- Chaque film, entrée du journal, liste et le profil (Top 4, clé TMDB) sont des documents Firestore dans `users/{uid}/…`.
  Seuls les documents modifiés sont envoyés ; hors connexion, les changements partent au retour du réseau.
- Règles de sécurité (`firestore.rules`) : un compte ne peut lire et écrire **que ses propres données**.
- **Face ID** (clé d'accès WebAuthn de l'iPhone, signature vérifiée localement) pour rouvrir l'appli sans taper le mot de passe.
- Délai avant de redemander l'identification réglable (1 min à 1 jour).
- Mot de passe oublié : lien de réinitialisation envoyé par email.
- Le SDK Firebase est intégré dans `js/vendor/firebase.js` (pas de CDN).

## Mise en ligne (GitHub Pages)

1. Dépôt GitHub → **Settings → Pages**
2. *Source* : **Deploy from a branch**, branche `main`, dossier `/ (root)` → **Save**
3. Après une minute, l'app est disponible sur `https://thomgros.github.io/JMDB/`

## Installation sur l'iPhone de Julia

1. Ouvrir le **lien magique** dans **Safari** (il configure la clé TMDB d'un coup, voir plus bas)
2. Bouton **Partager** → **Sur l'écran d'accueil** → **Ajouter**
3. L'icône JMDB apparaît : ouvrir l'app depuis cette icône

> Important : sur iPhone, l'app installée sur l'écran d'accueil a son propre espace de stockage.
> Il faut donc ouvrir le lien magique *puis* l'installer. Si la clé n'apparaît pas dans l'app installée,
> il suffit de la coller dans **Moi → Réglages**.

### Le lien magique

```
https://thomgros.github.io/JMDB/#/setup?key=CLE_TMDB&name=Julia
```

La clé TMDB n'est **jamais** écrite dans le code (le dépôt est public) : elle est stockée uniquement sur le téléphone.

## Obtenir la clé TMDB

1. Se connecter sur themoviedb.org → **Paramètres** → **API**
2. Demander une clé « Developer » (usage personnel, non commercial)
3. Copier la **Clé d'API** (32 caractères) ou le **Jeton d'accès en lecture** : les deux marchent

## Structure

```
index.html            page unique
css/style.css         style aux couleurs de Julia
js/app.js             écrans et navigation
js/store.js           données (localStorage)
js/tmdb.js            accès à TMDB
js/lock.js            connexion, Face ID, verrouillage
js/cloud.js           compte Firebase et synchronisation
js/vendor/firebase.js SDK Firebase (auth + firestore)
firestore.rules       règles de sécurité de la base
js/ui.js              composants (étoiles, affiches, feuilles…)
sw.js                 mode hors ligne
manifest.webmanifest  installation sur l'écran d'accueil
icons/, fonts/        icône et police du logo (Anton, licence OFL)
```

Aucune dépendance, aucune compilation : on modifie les fichiers et on pousse.

---
Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.
