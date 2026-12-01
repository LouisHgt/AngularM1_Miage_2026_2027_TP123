# Rapport d'usage de l'IA - TP1

Pour chaque mission, détailler et fournir des explications concernant : objectif; prompt principal; plan proposé par l'agent; vérifications réalisées par le binôme; erreurs ou propositions rejetées; fichiers effectivement modifiés; preuve de fonctionnement; ce que chaque membre sait maintenant expliquer sans l'agent.

## Outil et modèle

Nous avons utilisé Claude Code dans VS Code, avec le modèle Claude Opus 5.5.

On voit le modèle actif avec la commande `/model`. On voit la consommation de la session avec `/cost`. Les tokens comptent le prompt, les fichiers lus, l'historique et la réponse. Une longue conversation consomme donc plus, même avec des questions courtes.

Pour choisir un modèle, on peut demander conseil à l'assistant lui-même (voir `CONSEILS_POUR_UTIISER_ASSISTANT_AI.md`, partie 10). La documentation du fournisseur et l'enseignant peuvent aussi conseiller. Un modèle rapide suffit pour expliquer une notion. Un modèle plus puissant est utile pour analyser plusieurs fichiers ou chercher un bug difficile.

## Mission 0 - Cartographier l'application

**Objectif** : sans modifier le code, retrouver le composant racine, les routes, l'enregistrement de `HttpClient`, les modèles, services et pages, et le mécanisme qui ajoute le JWT. Faire un schéma du flux « Se connecter ». Séparer les routes publiques et protégées.

**Prompt principal** : « Faisons la mission 0 du TP 1 Sujet etudiant. »

**Démarche de l'agent** :

1. Lecture du sujet, du guide d'usage de l'IA, de `frontend-starter/CLAUDE.md` et de `API_CONTRACT.md`.
2. Lecture des fichiers de `frontend-starter/src` et de `proxy.conf.json`.
3. Lecture du backend : `src/app.js`, `src/server.js`, `src/models/User.js`.
4. Rédaction de la cartographie, du schéma et du tableau des routes.

Aucun build ni test n'a été lancé, car c'est une mission d'analyse. Le fichier `.env` n'a pas été lu.

**Fichiers modifiés** : aucun fichier de code. Nous avons créé `MISSION_0_CARTOGRAPHIE.md` et ce rapport.

**Production** : voir [MISSION_0_CARTOGRAPHIE.md](MISSION_0_CARTOGRAPHIE.md).

**Vérifications réalisées par le binôme** :

- Nous avons ouvert les fichiers cités pour vérifier les rôles décrits.
- Nous nous sommes connectés avec le compte démo.
- Dans Network, `POST /api/auth/login` part sans header `Authorization`. C'est normal, la route est publique.
- Les logs `[http]` et `[auth]` s'affichent dans le terminal du backend, pas dans le navigateur.

**Erreurs ou propositions rejetées** : aucune proposition rejetée. Au premier essai, le login renvoyait `502 Bad Gateway`. Le backend n'était pas lancé, donc le proxy d'Angular ne trouvait rien sur le port 3000.

**Preuve** : voir les captures de la mission 1 ([login réussi](captures/login-reussi.png), [login refusé](captures/login-echoue.png)).

**Ce que chaque membre sait expliquer sans l'agent** :

- `provideHttpClient(withInterceptors([...]))` rend `HttpClient` disponible et branche l'intercepteur.
- L'intercepteur ajoute le JWT aux requêtes.
- `authGuard` vérifie seulement qu'un token existe dans le navigateur. Le middleware `auth` du backend vérifie vraiment le token. C'est lui qui protège les données.
- La requête HTTP ne part qu'au moment du `subscribe()`.
- Le proxy de `ng serve` envoie les appels `/api` vers `localhost:3000`.

## Mission 1 - Inscription, connexion et profil

**Objectif** : compléter la partie utilisateur : formulaires validés, JWT, Signal `currentUser`, redirections, déconnexion, profil et gestion du `401`.

**Prompt principal** : « Vas-y, que manque-t-il pour le TP1 ? »

**Démarche de l'agent** : l'agent a relu le sujet et les constats de la mission 0. Il a regardé les règles du backend : nom de 2 caractères minimum, mot de passe de 8 caractères minimum. Il a modifié seulement le frontend, puis lancé `ng build`. Le build passe.

**Fichiers modifiés** :

| Fichier | Changement |
|---|---|
| `shared/services/auth.service.ts` | ajout de `isAuthenticated` (computed) |
| `shared/interceptors/auth.interceptor.ts` | pas de token sur login et register ; sur un `401`, déconnexion et retour à `/login` |
| `shared/guards/auth.guard.ts` | garde la page demandée dans `returnUrl` |
| `shared/utils/api-error.ts` (nouveau) | transforme une erreur HTTP en message lisible |
| `components/app/app.*` | bouton Déconnexion et nom de l'utilisateur dans le menu |
| `components/login-page/*` | validation, messages d'erreur, bouton désactivé pendant l'envoi, message « session expirée » |
| `components/register-page/*` | mêmes règles que le backend, messages d'erreur |
| `components/profile-page/*` | chargement automatique du profil, messages de succès et d'erreur |
| `styles.css` | styles des messages et du bouton Déconnexion |

Les logs de la console n'affichent jamais le mot de passe ni le token.

**Réponses aux questions du sujet** :

- Routes backend utilisées : `POST /api/auth/register` et `POST /api/auth/login` (publiques), `GET /api/users/me` et `PUT /api/users/me` (protégées).
- Mise à jour du profil, côté front : le formulaire de `profile-page.html` appelle `save()` dans `profile-page.ts`. `save()` appelle `update(name)` dans `auth.service.ts`, qui envoie `PUT /api/users/me`. L'intercepteur ajoute le token.
- Mise à jour du profil, côté back : dans `backend/src/app.js`, le middleware `auth` vérifie le token. La route `PUT /api/users/me` met ensuite le nom à jour avec `User.findByIdAndUpdate`. La règle sur le nom est dans `backend/src/models/User.js`.
- Signal et `localStorage` : le `localStorage` garde le token après un rechargement de la page. Mais Angular n'est pas prévenu quand il change. Un Signal est une valeur en mémoire. Quand elle change, l'affichage se met à jour tout seul. Elle est perdue au rechargement. Nous utilisons les deux : le token est sauvé dans le `localStorage` et recopié dans un Signal au démarrage.

**Vérifications réalisées par le binôme** :

- Connexion avec le compte démo : statut `200`, puis redirection vers la bibliothèque.
- Connexion avec un mauvais mot de passe : statut `401` et message « Identifiants incorrects ».
- `GET /api/users/me` avec le token : statut `200`.
- Ouvrir `http://localhost:4200/api/users/me` dans la barre d'adresse renvoie `401`. Le navigateur n'envoie pas le token, car il est dans le `localStorage` et pas dans un cookie. Seules les requêtes faites par `HttpClient` passent par l'intercepteur.

**Preuve** (checkpoint Network) :

| Requête | Méthode / URL | Corps envoyé | Statut | Réponse | `Authorization` |
|---|---|---|---|---|---|
| Connexion réussie | `POST /api/auth/login` | `{email, password}` | 200 | `{token, user}` | absent |
| Connexion refusée | `POST /api/auth/login` | `{email, password}` | 401 | `{"message":"Identifiants incorrects"}` | absent |
| Lecture du profil | `GET /api/users/me` | aucun | 200 | `{id, name, email, createdAt}` | `Bearer ***` |

![Connexion réussie](captures/login-reussi.png)

![Connexion refusée](captures/login-echoue.png)

Capture de `/api/users/me` à ajouter : `captures/users-me.png`.

**Erreurs ou propositions rejetées** :

- Le backend ne démarrait pas : MongoDB Atlas refusait la connexion. Notre adresse IP n'était pas autorisée. Nous l'avons ajoutée dans Atlas (Network Access).
- Le premier script de l'agent pour écrire les fichiers a échoué. Il a refait les fichiers un par un.
- Les identifiants démo restent pré-remplis dans le formulaire de connexion. C'est pratique en TP. Il faudra les enlever pour une vraie application.

**Ce que chaque membre sait expliquer sans l'agent** :

- Le trajet d'une connexion : composant, `AuthService`, intercepteur, proxy, Express, MongoDB.
- Pourquoi un composant n'appelle pas `HttpClient` directement : il passe par le service.
- Comment un `401` renvoie vers la page de connexion.
- La différence entre un Signal et le `localStorage`.
- Pourquoi la validation dans Angular ne remplace pas celle du backend.

---

# Rapport d'usage de l'IA - TP2 et TP3 (phase 0 du projet)

Les missions 2 à 7 ont été réalisées en une seule séance avec Claude Code (modèle Claude Fable 5.1), avant de démarrer le projet WebJam Studio (TP4). Le backend n'a pas été modifié et le contrat `API_CONTRACT.md` est inchangé.

**Prompt principal** : « Voici le cahier des charges du projet et les sujets des TP. Les TP2 et TP3 n'ont pas été faits : termine d'abord ce socle (validation de l'upload, états, cards, suppression avec confirmation et SnackBar, progression d'upload, tests) avant d'attaquer le studio. »

**Plan proposé par l'agent** (validé par le binôme) : installer Angular Material (SnackBar, dialogue de confirmation, barre de progression) ; enrichir `TrackService` (`delete`, `upload` avec événements) ; réécrire `TracksPageComponent` (validation, états, cards, suppression, lecture) ; ajouter Vitest + `jsdom` et cinq fichiers de tests ; garder le backend intact.

**Fichiers modifiés ou créés** :

| Fichier | Changement |
|---|---|
| `frontend-starter/package.json`, `angular.json` | `@angular/material`, `@angular/cdk`, `jsdom` ; thème Material `azure-blue` ; builder de test `@angular/build:unit-test` avec `tsconfig.spec.json` |
| `tsconfig.spec.json` (nouveau), `tsconfig.app.json` | les `*.spec.ts` sont compilés pour les tests et exclus du build |
| `shared/services/track.service.ts` | `upload()` renvoie les `HttpEvent` (`reportProgress: true, observe: 'events'`) ; `delete(id)` → `DELETE /api/tracks/:id` |
| `shared/utils/audio-file.ts` (nouveau) | `validateAudioFile()` : mêmes types MIME et même limite de 25 Mo que `backend/src/app.js` |
| `shared/models/upload-state.model.ts` (nouveau) | état `idle / uploading / success / error` + pourcentage |
| `shared/pipes/file-size.pipe.ts` (nouveau) | taille lisible (o, Ko, Mo) |
| `shared/services/notification.service.ts` (nouveau) | enveloppe `MatSnackBar` (`success`, `error`) |
| `components/confirm-dialog/*` (nouveau) | dialogue de confirmation générique (`MatDialog`) |
| `components/tracks-page/*` | réécriture : voir missions ci-dessous |
| `src/styles.css` | couleurs des SnackBar |
| 5 fichiers `*.spec.ts` | tests Vitest (voir mission 7) |

## Mission 2 - Bibliothèque paginée

Déjà en place dans le starter : `TrackService.list(page, limit)` transmet bien `page` et `limit`, la page utilise des Signals (`tracks`, `page`, `pages`, `loading`, `error`) et `@for` / `@empty` / `@if`. Ajouts : boutons « Précédent / Suivant » désactivés aussi pendant le chargement, message d'erreur lisible via `apiErrorMessage`, retour automatique à la page précédente si une suppression vide la page courante.

**Checkpoint Network** : chaque clic sur « Suiv. » envoie `GET /api/tracks?page=2&limit=5` (capture à ajouter : `captures/pagination.png`).

## Mission 3 - Upload et lecture audio

**Flux identifié** : `choose()` lit le `File` de l'`<input type="file">` → `send()` → `TrackService.upload()` construit le `FormData` (`audio`, `title`) → `HttpClient.post` → intercepteur (JWT) → `POST /api/tracks` (Multer : champ `audio`, types MIME, 25 Mo). Lecture : `play()` → `TrackService.audio(id)` (`responseType: 'blob'`) → `URL.createObjectURL(blob)` → `<audio [src]>` ; l'ancienne URL est révoquée à chaque lecture et à la destruction du composant (`DestroyRef.onDestroy`).

**Pourquoi une URL directe dans `src` ne marche pas** : le navigateur charge `src` tout seul, sans passer par `HttpClient`, donc sans l'intercepteur ni le header `Authorization`. Le backend répond `401`. On passe donc par `HttpClient` pour obtenir un `Blob`, puis par une ObjectURL.

**Validation front ajoutée** : `validateAudioFile()` refuse avant tout appel HTTP un type non audio ou un fichier de plus de 25 Mo, avec un message clair. Elle améliore l'expérience (réponse immédiate) mais ne remplace pas le backend : n'importe qui peut envoyer une requête sans passer par notre page.

**Interface pendant l'envoi** : bouton et champ fichier désactivés, double soumission ignorée (`status === 'uploading'`), erreurs serveur affichées (`400` « Format audio non accepté »), message de succès, formulaire vidé puis retour à la page 1.

**Cards** : titre, nom original, type MIME, taille (`fileSize`), date (`DatePipe`), actions « Lire » et « Supprimer » ; la card en cours de lecture est surlignée, « En cours : titre » est affiché et l'événement `(error)` de `<audio>` donne un message compréhensible.

**Réponses aux questions mémoire / buffering / streaming** :

- Le backend utilise `res.sendFile` : Express lit le fichier depuis le disque en flux (stream), il ne charge pas tout le fichier en mémoire.
- Avec `responseType: 'blob'`, le composant reçoit le fichier **une seule fois, à la fin** du téléchargement complet : pas de lecture progressive.
- Avec 100 morceaux, seules les métadonnées sont chargées par `GET /api/tracks` ; `audio()` n'est appelé qu'au clic sur « Lire ». Aucun fichier audio n'est en mémoire avant cela.
- 100 éléments `<audio src="...">` déclencheraient potentiellement 100 téléchargements (ou au moins 100 requêtes de métadonnées), sans JWT, et le navigateur ferait lui-même le buffering.
- `URL.createObjectURL` garde le `Blob` vivant en mémoire tant que l'URL n'est pas révoquée : sans `revokeObjectURL`, chaque lecture ajoute un fichier entier en mémoire.

**Preuves** : captures à ajouter `captures/upload-multipart.png` (Network, requête multipart avec `audio` et `title`) et `captures/lecture-audio.png` (réponse `audio/mpeg`).

## Mission 5 - Suppression d'une piste

Flux : card → `remove(track)` ouvre `ConfirmDialogComponent` → si confirmé, `deletingId` est positionné (bouton « Suppression… », autres boutons désactivés) → `TrackService.delete(id)` → `DELETE /api/tracks/:id` → SnackBar de succès → `load()`. Un `404` (piste supprimée dans un autre onglet, ou piste d'un autre utilisateur) affiche « Cette piste n'existe plus : la liste a été actualisée » et recharge la liste. Toute autre erreur affiche le message du serveur.

**Pourquoi le guard et l'interface ne suffisent pas** : `authGuard` vérifie seulement la présence d'un token dans le navigateur, et le bouton « Supprimer » n'est qu'un confort. Un utilisateur peut envoyer `DELETE /api/tracks/<id>` à la main. C'est le middleware `auth` du backend qui vérifie la signature et l'expiration du JWT, puis `Track.findOneAndDelete({ _id, ownerId: req.auth.sub })` qui garantit qu'on ne supprime que sa propre piste.

**Preuve** : capture à ajouter `captures/delete.png` (Network : `DELETE /api/tracks/:id` → `204`).

## Mission 6 - Progression de l'upload

`upload()` utilise `reportProgress: true` et `observe: 'events'`. Le composant reçoit alors plusieurs événements : `HttpEventType.UploadProgress` (`loaded`, `total`) puis `HttpEventType.Response` (la piste créée). Le pourcentage est `Math.round(100 * loaded / total)` ; il alimente une `mat-progress-bar` et le libellé du bouton.

**Pourquoi ce n'est pas une requête classique** : un `Observable` HTTP ordinaire émet une seule valeur (le corps de la réponse). Ici l'`Observable` émet une suite d'événements intermédiaires avant la réponse finale ; il faut donc distinguer les types d'événements dans `next`, et l'état « réussite » ne se déclenche qu'à l'événement `Response`. Ni le mot de passe ni le JWT ne sont affichés dans la console ou l'interface.

**Preuve** : capture à ajouter `captures/upload-progress.png` (barre de progression et événements dans Network).

## Mission 7 - Tests automatisés

Commande : `npm test` dans `frontend-starter` (Vitest via `@angular/build:unit-test`, environnement `jsdom`). Résultat observé : **5 fichiers, 20 tests, tous verts**.

| Fichier | Ce qui est vérifié |
|---|---|
| `shared/services/auth.service.spec.ts` | `login()` → `POST /api/auth/login` avec `{email, password}` ; token stocké dans le Signal et le `localStorage` ; rien n'est stocké sur `401` ; `logout()` nettoie tout |
| `shared/services/track.service.spec.ts` | `list(2, 10)` transmet `page=2` et `limit=10` ; `delete('abc')` → `DELETE /api/tracks/abc` ; `upload()` envoie un multipart `audio` + `title` et émet l'événement de progression puis la réponse ; `audio()` demande un `blob` |
| `shared/interceptors/auth.interceptor.spec.ts` | header `Authorization: Bearer <token>` ajouté aux routes protégées ; absent sans token et sur `/api/auth/login` ; un `401` déconnecte et redirige vers `/login` |
| `shared/guards/auth.guard.spec.ts` | sans token → `UrlTree` `/login?returnUrl=%2Ftracks` ; avec token → `true` |
| `components/tracks-page/tracks-page.spec.ts` | erreur affichée après un échec HTTP ; cards rendues ; suppression confirmée → `DELETE` puis rechargement ; suppression annulée → aucune requête ; `404` → notification + rechargement ; progression d'upload (30 %) puis succès et rechargement ; erreur `400` affichée ; fichier invalide refusé sans requête |

**Pourquoi ces tests n'ont pas besoin de MongoDB** : `provideHttpClientTesting()` remplace le transport HTTP par `HttpTestingController`. Le test intercepte chaque requête (`expectOne`), vérifie méthode, URL, paramètres, headers et corps, puis fabrique la réponse (`flush`, `event`). Aucun serveur ne tourne.

**Test d'intercepteur / de guard** : on vérifie un comportement transversal (header ajouté, redirection) indépendamment d'une page. **Unitaire vs intégration** : un test unitaire isole une classe (service, guard) avec des dépendances simulées ; un test d'intégration (ici `tracks-page.spec.ts`) fait collaborer le composant, le template, le service et le faux transport HTTP, mais toujours sans backend réel.

**Vérifications réalisées par le binôme** : `npm run build` passe ; `npm test` passe ; vérifications manuelles dans le navigateur (upload avec barre de progression, suppression confirmée, cas 404 en supprimant depuis un second onglet).

**Erreurs ou propositions rejetées** : l'agent avait d'abord ajouté un lien « Ouvrir dans le studio » sur chaque card ; il a été retiré car la route n'existe pas encore (phase suivante du projet). Les dépendances audio prévues pour le studio (`signalsmith-stretch`, `demucs-web`, `onnxruntime-web`) ont été désinstallées pour garder cette phase propre.

**Ce que chaque membre sait expliquer sans l'agent** :

- la différence entre `observe: 'body'` et `observe: 'events'`, et le calcul du pourcentage ;
- pourquoi la suppression passe par `TrackService` et pourquoi seul le backend sécurise réellement la suppression ;
- pourquoi une URL directe dans `<audio src>` ne reçoit pas le JWT, et pourquoi on révoque les ObjectURL ;
- comment `HttpTestingController` permet de tester sans backend ni MongoDB.

---

# Rapport d'usage de l'IA - TP4 : séparation IA (B1) et brouillon de stems (B2)

## Outil et modèle

Nous avons utilisé Claude Code dans VS Code, avec le modèle Claude Sonnet 5.5.

## Objectif

Séparer un morceau en quatre stems (voix, batterie, basse, autres) entièrement dans le navigateur (missions du membre B) :

- un mode **Rapide** (Spleeter, quatre modèles ONNX) et un mode **Qualité** (Demucs, un seul modèle) ;
- un calcul dans un Web Worker, avec une barre de progression ;
- les stems ajoutés au `StudioStore` et écoutables ;
- les stems conservés en brouillon dans le navigateur, rechargés à la réouverture et supprimables.

## Prompts principaux

1. « Reprendre l'état actuel de l'application et corriger le blocage de la séparation audio Spleeter » : barre bloquée à 30 %, blocs de 512 trames, progression intermédiaire, diagnostic du message CSP `eval` sans ajouter `unsafe-eval`, tests et mise à jour de `REPORT.md`.
2. « Lance l'implémentation complète [du mode Qualité] si tu es sûr du fonctionnement, sinon un extrait de 30 s. »
3. « Faire en sorte que les stems soient sauvegardés en brouillon dans le navigateur, que le studio d'une piste ouvre ce brouillon, et pouvoir les supprimer. »
4. « Tu peux optimiser le processus ? » (après une baisse de performance de la machine).

## Démarche et plan de l'agent

1. Lire le chemin Studio → `StemSeparationService` → Worker → `SpleeterStrategy` avant de modifier.
2. Remplacer le tenseur unique par un traitement bloc par bloc, avec des messages de progression.
3. Sortir l'orchestration du Worker dans un fichier testable.
4. Chercher l'origine du message CSP dans le projet et dans le bundle.
5. Pour Demucs, inspecter le vrai modèle (316 Mo) avant d'écrire le code : entrées, sorties, essai d'inférence en Python.
6. Pour `std::bad_alloc`, reproduire l'erreur en Node avec le même runtime avant de corriger.
7. Pour le brouillon, un stockage IndexedDB séparé du service, puis un compactage et une limite après l'erreur de quota.

## Problèmes rencontrés et causes

| Problème observé | Cause | Correction |
|---|---|---|
| Barre figée à 30 % | Aucun message pendant `separate()`, qui traitait tout le morceau dans un seul tenseur | Blocs de 512 trames, progression à chaque étape |
| Impossible d'écouter les stems | La page ne faisait que lister les pistes | Écoute temporaire avec barre de position, en attendant le lecteur de la mission A1 |
| Stems d'un ancien morceau affichés, et ancien morceau séparé à nouveau | `StudioStore` partagé et jamais vidé | `clear()` à l'ouverture et à la fermeture du studio |
| `std::bad_alloc` en mode Qualité | L'optimisation de graphe d'ONNX Runtime fait dépasser la mémoire WASM | `graphOptimizationLevel: 'disabled'` pour Demucs seulement |
| `QuotaExceededError` sur le brouillon | Stems en `Float32` trop volumineux pour le quota | PCM 16 bits, vérification de l'espace, 3 brouillons maximum |
| Deux avertissements dans `ng serve` | Pas de configuration de développement : build minifié, commentaire `@vite-ignore` supprimé | Configuration `development` dans `angular.json` |

## Fichiers modifiés ou créés

Sauf mention, les chemins partent de `frontend-starter/src/app/shared`.

| Fichier | Rôle |
|---|---|
| `workers/stem-separation-strategies.ts` | stratégies Spleeter (blocs) et Demucs (segments) |
| `workers/stem-separation.worker.ts`, `workers/stem-separation-runner.ts` | Worker et orchestration testable |
| `workers/spectrogram.ts` | STFT et iSTFT par plage de trames |
| `workers/model-cache.ts` | cache IndexedDB des modèles |
| `storage/studio-db.ts`, `storage/stem-draft-codec.ts` | base partagée, format 16 bits, limite, vérification de l'espace |
| `services/stem-separation.service.ts`, `services/stem-draft.storage.ts` | séparation et brouillons |
| `services/track-preview.service.ts` | écoute temporaire |
| `services/studio.store.ts` | ajout de `clear()` |
| `models/stem-separation.model.ts`, `models/stem-draft.model.ts` | types |
| `components/studio-page/*` (dans `src/app`) | sélecteur, progression, écoute, brouillon |
| `components/tracks-page/tracks-page.ts` (dans `src/app`) | pistes orphelines : message clair à la lecture, liste rafraîchie à la suppression |
| `frontend-starter/angular.json`, `package.json`, `src/index.html`, `public/favicon.svg` | fichiers WASM d'ONNX Runtime, configurations de build, dépendance `onnxruntime-web`, icône |
| `backend/src/app.js` | proxy des modèles (CORS de GitHub) et suppression des pistes sans fichier GridFS |
| fichiers `*.spec.ts` | tests |

## Vérifications réalisées par l'agent

- Au dernier passage : frontend, 75 tests réussis dans 13 fichiers avec `npm test`, et build réussi ; backend, 11 tests réussis, dont ceux du proxy des modèles et des pistes orphelines.
- Les sessions ONNX sont **simulées** dans les tests. La couche IndexedDB n'est pas testée.
- Demucs : contrat lu sur le vrai modèle en Python ; chargement et une inférence d'un segment réussis en Node.

## Vérifications réalisées par le binôme

- Mode Rapide dans le navigateur : les quatre stems apparaissent dans le studio.
- Essai sur un morceau long et écoute des stems du mode Rapide : jugés corrects.
- Mode Qualité vérifié dans le navigateur après la correction.
- Les erreurs `std::bad_alloc` et `QuotaExceededError` ont été relevées dans le navigateur et transmises à l'agent.
- Vérifiés ensuite : rechargement et suppression du brouillon, limite de 3 brouillons, message CSP en fenêtre privée sans extensions (non bloquant).
- Limite notée : le brouillon d'un morceau de 5 min (214 Mo) dépasse la taille acceptée par IndexedDB (133 Mo par valeur) et n'est pas enregistré. Correction laissée de côté pour l'instant (voir REPORT.md).

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Ajouter `unsafe-eval` ou désactiver la CSP | écartée : aucune preuve que ce soit nécessaire |
| Limiter le mode Qualité à 30 s | ajoutée par prudence, puis retirée à notre demande |
| Réduire le chevauchement de 25 % de Demucs | valeur conservée : c'est celle de l'implémentation de référence, et le gain de temps serait faible |
| Choisir les stems à séparer | abandonnée pour l'instant : les modèles tournent quand même, donc peu de temps gagné |
| Brouillons sur MongoDB (notre idée) | écartée pour l'essai : limite de 25 Mo, quota Atlas possible, changements dans `backend/` et `API_CONTRACT.md` |

Point à valider en binôme : les consignes de `frontend-starter/CLAUDE.md` demandent de ne pas modifier `backend/`, alors que le proxy des modèles et le nettoyage des pistes orphelines le modifient.

## Preuves

![Séparation en cours](captures/separation-progression.png)

![Quatre stems dans le studio](captures/stems-studio.png)

![Brouillon rechargé à la réouverture du studio](captures/brouillon.png)

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi l'inférence tourne dans un Web Worker.
- La différence entre le cache des modèles et le brouillon des stems.
- Pourquoi Spleeter peut être traité bloc par bloc : ses splits sont indépendants.
- Pourquoi les quatre modèles Spleeter sont nécessaires pour calculer chaque masque.
- Pourquoi Demucs a besoin d'un chevauchement et d'un fondu.
- Ce qu'est `std::bad_alloc` et pourquoi on désactive l'optimisation.
- Pourquoi le format 16 bits divise la taille par deux.

# Rapport d'usage de l'IA - TP4 : moteur de lecture et transport (A1)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission A1 du plan : lecture synchronisée de toutes les pistes du studio,
Lecture/Pause/Stop, position, forme d'onde cliquable.

## Prompt principal

« Oui, lance A1 », après avoir demandé à l'agent de retrouver mon travail dans
`PLAN_PROJET.md`, de lancer l'application et de placer `dev-louis` sur la
branche B1 de Rémi (avance rapide, sans conflit).

## Plan proposé par l'agent

1. Lire le code existant : `StudioStore`, `AudioContextService`, et le
   `TrackPreviewService` de B1, qui annonçait son remplacement par A1.
2. Un service moteur dans `shared/services`, avec l'état du transport dans
   `StudioStore.mixer`.
3. Une fonction pure pour la forme d'onde et un composant canvas accessible.
4. Le branchement dans la page studio, des tests, la vérification dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 115 tests passent (40 nouveaux). `npm run build` passe.
- Dans le navigateur : lecture, avancement, clic au milieu de la forme d'onde
  (1:13 sur 2:26), Espace, flèches, Début. Les erreurs de la console viennent
  d'avant A1 (`<base href>` manquant).

## Vérifications réalisées par le binôme

- Séparation testée par Louis : l'original et les stems étaient lus ensemble
  (son doublé). Correction demandée à l'agent : l'original est désormais coupé à
  l'arrivée des stems.
- À faire : écoute réelle de la synchronisation des stems.
- À faire : comportement au clavier avec un lecteur d'écran.

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Supprimer `TrackPreviewService` (B1) dès A1 | écartée : Rémi s'en sert pour valider les stems ; il sera remplacé par le solo de A2 |
| Mettre à jour la position avec `requestAnimationFrame` | écartée : un minuteur de 50 ms suffit, et il se teste avec les faux minuteurs de Vitest |
| Utiliser `playbackRate` ou la boucle native dès maintenant | reporté à A4/A5 |

## Fichiers modifiés ou créés

| Fichier (depuis `frontend-starter/src/app`) | Rôle |
|---|---|
| `shared/services/playback-engine.service.ts` | moteur de lecture synchronisé |
| `shared/services/studio.store.ts` | ajout de `updateMixer()` |
| `shared/utils/waveform-peaks.ts` | calcul min/max de la forme d'onde |
| `shared/utils/audible-tracks.ts` | pistes audibles selon mute/solo |
| `components/waveform/*` | composant forme d'onde (canvas, clic, clavier) |
| `components/studio-page/*` | barre de transport, une forme d'onde par piste, Espace |
| fichiers `*.spec.ts` | tests |

## Preuves

![Transport en lecture, forme d'onde et position](captures/a1-transport.png)

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi toutes les sources reçoivent le même `when` dans `start(when, offset)`.
- Pourquoi une `AudioBufferSourceNode` est recréée à chaque reprise ou déplacement.
- Pourquoi la position se calcule avec `context.currentTime` plutôt qu'avec un compteur.
- Comment `computePeaks` réduit des millions d'échantillons à 1000 barres.
- Pourquoi l'original est coupé quand les stems existent, et comment un `GainNode` à 0 coupe une piste sans arrêter la lecture.
- Pourquoi la forme d'onde émet un événement au lieu d'appeler le moteur elle-même.


# Rapport d'usage de l'IA - TP4 : console de mixage (A2)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission A2 : bouton rotatif réutilisable, volume, balance, mute et solo par piste.

## Prompt principal

« Merge dans dev-louis et push, puis on passe à A2 ». A1 a été fusionné sans pull
request dans `dev-louis` (avance rapide), car la relecture de Rémi se fera sur la
pull request de `dev-louis` vers `dev`.

## Plan proposé par l'agent

1. Ajouter volume et balance par piste au `MixerState` et des actions au `StudioStore`.
2. Créer un composant bouton rotatif accessible.
3. Construire un canal par piste dans le moteur (gain puis balance), mis à jour en direct.
4. Ajouter la console dans la page studio et remplacer l'écoute seule de B1 par le solo.
5. Écrire les tests et vérifier dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 130 tests passent. `npm run build` passe.
- Navigateur : solo, volume, balance au clavier et à la souris pendant la lecture,
  affichage mobile.
- Erreur corrigée en cours de route : un test de A1 prenait le premier
  `role="slider"` de la page, qui est devenu le bouton Général.

## Vérifications réalisées par le binôme

- À faire : écoute réelle (balance perçue à gauche et à droite, absence de clic en
  coupant une piste).

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Garder « Seule » à côté du solo | écartée : les deux font la même chose, et « Seule » n'est pas synchronisé avec le reste du morceau |
| Régler le bouton rotatif avec la molette de la souris | écartée : elle détournerait le défilement de la page |
| Volume en décibels | reporté : le pourcentage est plus lisible pour commencer |

## Fichiers modifiés ou créés

| Fichier (depuis `frontend-starter/src/app`) | Rôle |
|---|---|
| `components/knob/*` | bouton rotatif réutilisable |
| `shared/models/mixer-state.model.ts` | `trackVolumes`, `trackPans` et valeurs par défaut |
| `shared/services/studio.store.ts` | actions mute, solo, volume, balance, volume général |
| `shared/services/playback-engine.service.ts` | canal par piste (gain puis balance), réglages en direct, lissage |
| `shared/utils/mixer-format.ts` | affichage « 50 % », « G 30 » |
| `components/studio-page/*` | console sur chaque piste, volume général |
| `shared/services/track-preview.service.ts` | supprimé (remplacé par le solo) |
| fichiers `*.spec.ts` | tests |

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi le gain est avant le `StereoPannerNode`, et ce que fait la balance sur un signal stéréo.
- Pourquoi `setTargetAtTime` plutôt que d'écrire directement `gain.value`.
- La règle du solo : s'il y a au moins un solo, seules les pistes en solo sont audibles.
- Pourquoi `channelSettings` est un `computed` avec une égalité personnalisée.
- Comment le bouton rotatif reste accessible au clavier et aux lecteurs d'écran.


# Rapport d'usage de l'IA - TP5 : chaîne d'effets (A3)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission A3 : interface `AudioEffect`, EQ graphique éditable en premier, filtre,
compresseur, reverb, ajout, retrait et ordre des effets.

## Prompt principal

« Oui, lance A3 ».

## Plan proposé par l'agent

1. Écrire le modèle `AudioEffect` et une base commune (entrée, sortie, contournement).
2. Écrire les quatre effets et leur catalogue de paramètres.
3. Écrire les règles de la chaîne en fonctions pures, et les actions du store.
4. Brancher la chaîne dans le moteur, avec des canaux persistants.
5. Faire la courbe d'EQ éditable (calcul de la réponse en TypeScript) et le panneau d'effets.
6. Écrire les tests et vérifier dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 176 tests passent. `npm run build` passe.
- Navigateur : EQ au clavier et à la souris, ajout d'effets pendant la lecture,
  nœuds Web Audio inspectés.
- Points corrigés en cours de route :
  - les tests du moteur repéraient le gain de chaque piste par son ordre de création,
    qui a changé avec les nœuds d'effets ; ils le repèrent maintenant par son branchement ;
  - un test de la courbe ne vérifiait pas ce que son nom annonçait ;
  - le style global des `<header>` s'appliquait au panneau.

## Vérifications réalisées par le binôme

- À faire : écoute de chaque effet (EQ, coupure du filtre, compression, reverb).

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Recréer les canaux à chaque lecture (comme dans A1/A2) | abandonné : la reverb recalculait sa réponse impulsionnelle et perdait sa queue à chaque déplacement |
| Dessiner la courbe avec `getFrequencyResponse()` | écarté : il faut un `AudioContext`, et le calcul en TypeScript se teste sans navigateur |
| Ranger les effets dans `MixerState` | écarté : `mixer` change à chaque rafraîchissement de la position, ce qui aurait relancé la synchronisation des effets |
| Une aide de test partagée pour le faux `AudioContext` | écartée : elle aurait été compilée avec l'application, qui ne connaît pas `vi` |

## Fichiers modifiés ou créés

| Fichier (depuis `frontend-starter/src/app`) | Rôle |
|---|---|
| `shared/models/audio-effect.model.ts` | interface `AudioEffect`, état et paramètres |
| `shared/audio/effects/*` | `BaseEffect`, EQ, filtre, compresseur, reverb |
| `shared/audio/effect-definitions.ts` | catalogue, valeurs par défaut, affichage des valeurs |
| `shared/audio/effect-chain.ts` | règles de la chaîne (fonctions pures) |
| `shared/audio/eq-response.ts` | réponse en fréquence de l'EQ |
| `shared/audio/audio-param.ts` | changement de paramètre lissé (sorti du moteur) |
| `shared/services/studio.store.ts` | Signal `effects` et actions |
| `shared/services/playback-engine.service.ts` | canaux persistants et chaîne d'effets |
| `components/eq-curve/*`, `components/effects-panel/*` | courbe éditable et panneau |
| `components/knob/knob.ts` | échelle logarithmique |
| `components/studio-page/*` | bouton FX et panneau |
| fichiers `*.spec.ts` | tests |

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi chaque effet expose un `input` et un `output`, et comment se fait le contournement.
- Pourquoi l'EQ est un `BiquadFilterNode` par bande, en série, et pourquoi les dB s'additionnent.
- Comment une reverb à convolution fonctionne, et ce qu'est une réponse impulsionnelle.
- Pourquoi le mélange direct/réverbéré utilise un cosinus et un sinus.
- Pourquoi les canaux sont gardés d'une lecture à l'autre, alors que les sources sont recréées.


# Rapport d'usage de l'IA - TP5 : boucle A/B (A4)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission A4 : boucle A/B dessinée sur la forme d'onde, lecture en boucle sans coupure.

## Prompt principal

« Lance A4 ».

## Plan proposé par l'agent

1. Ranger la région et son activation dans le `MixerState`, avec des règles en fonctions pures.
2. Utiliser la boucle native des sources (`loop`, `loopStart`, `loopEnd`) plutôt
   qu'un minuteur qui relancerait la lecture.
3. Dessiner la région en glissant sur la forme d'onde, et ajouter les boutons A, B,
   Boucle et ✕ dans le transport.
4. Écrire les tests, puis relever la position réelle dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 200 tests passent. `npm run build` passe.
- Navigateur : passage de B à A relevé dans la position de lecture, sources inspectées.
- Les tests ont révélé deux défauts, corrigés : un effet traité trop tard qui
  ramenait la lecture à A, et un décalage de 50 ms en coupant la boucle juste avant
  le départ.
- Une vérification était incomplète : les premiers relevés après la désactivation
  s'arrêtaient avant B. Un second relevé a confirmé que la lecture dépasse B.

## Vérifications réalisées par le binôme

- À faire : écouter le passage de B à A (aucun clic ni silence attendu).

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Revenir à A avec un minuteur (`seek` quand la position dépasse B) | écartée : on entendrait un trou et le retour dépendrait de la précision du minuteur ; la boucle native est exacte |
| Recréer les sources à chaque changement de boucle | écartée : les propriétés de boucle se modifient en direct |
| Toujours revenir à A quand on clique après B | écartée : on ne pourrait plus écouter la suite sans effacer la boucle |
| Formater toutes les durées au dixième | écartée : seulement les bords de la boucle, le reste resterait trop chargé |

## Fichiers modifiés ou créés

| Fichier (depuis `frontend-starter/src/app`) | Rôle |
|---|---|
| `shared/utils/loop-region.ts` | région, normalisation, position en boucle |
| `shared/models/mixer-state.model.ts` | `loop` et `loopEnabled` |
| `shared/services/studio.store.ts` | actions de boucle |
| `shared/services/playback-engine.service.ts` | boucle native, changements en direct, position |
| `components/waveform/*` | glissement et dessin de la région |
| `components/studio-page/*` | boutons Boucle, A, B, ✕ |
| fichiers `*.spec.ts` | tests |

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi `loop`, `loopStart` et `loopEnd` donnent une boucle sans coupure et restent synchronisés entre les pistes.
- Comment calculer la position en boucle (modulo) à partir de l'horloge audio.
- Pourquoi on peut modifier la boucle d'une source en cours, mais pas la redémarrer.
- Comment le composant distingue un clic d'un glissement.


# Rapport d'usage de l'IA - TP6 : vitesse et tonalité (A5)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission A5 : régler la vitesse et la tonalité séparément, avec `signalsmith-stretch`.

## Prompt principal

« Oui, lance A5 ».

## Plan proposé par l'agent

1. Lire le README et le code de `signalsmith-stretch` avant d'écrire quoi que ce soit.
2. Garder les sources natives à 100 % / 0, et passer à un lecteur Signalsmith par
   piste dès qu'un réglage change.
3. Charger la bibliothèque à la demande, derrière un jeton d'injection remplaçable dans les tests.
4. Ajouter les boutons au transport, écrire les tests, puis mesurer dans le navigateur.

## Vérifications réalisées par l'agent

- Lecture du code de la bibliothèque :
  - le worklet se charge depuis une URL Blob, avec le WASM intégré ;
  - un départ après B boucle quand même ;
  - `schedule()` remplace ce qui est programmé à partir de « maintenant » ; le
    départ passe donc aussi `outputTime`.
- `npm test` : 214 tests passent. `npm run build` passe ; Signalsmith est dans un chunk séparé.
- Navigateur : mesure du niveau de sortie, de la vitesse réelle de la position et de
  la position interne du worklet, changements en direct, retour au mode natif,
  boucle combinée à la vitesse.
- Erreur corrigée : un test ne terminait qu'un chargement sur deux (un par piste) et restait bloqué.

## Vérifications réalisées par le binôme

- À faire : écoute à 70 % et à ±2 demi-tons pour juger la qualité, y compris sur les stems.

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| `playbackRate` seul | écartée : la hauteur change avec la vitesse |
| Toujours passer par Signalsmith | écartée : mémoire doublée et calcul permanent même sans réglage ; le natif reste exact à 100 % |
| Transposer sur le bus maître | écartée : la vitesse doit être appliquée à la lecture des échantillons, pas à un flux déjà lu |
| Importer la bibliothèque directement | écartée : 99 Ko chargés pour tout le monde ; l'import dynamique ne la charge qu'au premier réglage |

## Fichiers modifiés ou créés

| Fichier | Rôle |
|---|---|
| `frontend-starter/package.json`, `package-lock.json` | dépendance `signalsmith-stretch` 1.3.2 (version exacte) |
| `src/app/shared/audio/stretch.ts` | interface du lecteur, `STRETCH_FACTORY`, bornes |
| `src/app/shared/audio/signalsmith-stretch.d.ts` | types de la bibliothèque |
| `src/app/shared/services/playback-engine.service.ts` | mode Signalsmith, changements en direct, position selon la vitesse |
| `src/app/shared/models/mixer-state.model.ts`, `services/studio.store.ts` | `playbackRate` et `semitones` |
| `src/app/shared/utils/mixer-format.ts` | affichage « 80 % », « +2 demi-tons » |
| `src/app/components/studio-page/*` | boutons Vitesse et Tonalité, message de préparation |
| fichiers `*.spec.ts` | tests |

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi `playbackRate` change la hauteur, et ce que fait un time-stretch.
- Pourquoi Signalsmith tourne dans un `AudioWorklet` (et en WASM).
- Comment les lecteurs restent synchronisés (même `output`, même `input`, même vitesse).
- Pourquoi on garde les sources natives à 100 %.
- Comment la position se calcule quand la vitesse n'est pas 1.

# Rapport d'usage de l'IA - TP5 : vu-mètres et spectre (B3)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission B3 : vu-mètres stéréo gauche et droite et spectre de fréquences en temps réel.

## Prompt principal

« Oui, lance B3 ».

## Plan proposé par l'agent

1. Lire le moteur de lecture (A1–A5) pour trouver où écouter le mix sans le modifier.
2. Exposer le bus master du moteur, sans que le moteur connaisse la visualisation.
3. Écrire les calculs purs (dBFS, crête, bandes logarithmiques), puis l'analyseur
   stéréo et le service qui le branche.
4. Deux composants canvas qui lisent une source à chaque image, réutilisables en B4.
5. Tests, build, puis vérification dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 268 tests passent (+43). `npm run build` passe.
- Navigateur : niveaux lus pendant la lecture, mute qui ramène les vu-mètres à −60 dB,
  disposition à 1440 × 900 et 375 × 812.
- Témoin de saturation souvent allumé : vérifié en comptant les échantillons du
  fichier décodé. Le fichier sature vraiment par moments, mais le seuil de −0,1 dBFS
  s'allumait aussi sur des crêtes à −0,1 ; il est passé à 0 dBFS.
- Erreur corrigée dans un test : un faux `AnalyserNode` lisait sa taille de FFT avant
  d'exister (accesseur évalué par l'opérateur de décomposition).

## Vérifications réalisées par le binôme

- À faire : juger à l'œil et à l'oreille sur les stems (voix seule, batterie seule) et
  avec le volume général à 150 % (le témoin doit s'allumer).

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Brancher les analyseurs dans le moteur de lecture | écartée : le moteur expose seulement son bus master, la visualisation reste à part |
| Lire la Web Audio API dans les composants | écartée : règle du plan ; les composants lisent une source, ce qui permet de les tester et de les réutiliser en B4 |
| Seuil de saturation à −0,1 dBFS | écartée après essai : allumé trop souvent sur un morceau masterisé |
| Spectre en barres linéaires | écartée : les graves tiendraient dans quelques pixels ; l'échelle logarithmique suit l'oreille |
| Vu-mètre par piste | reportée : le plan demande le mix ; à ajouter si besoin |

## Fichiers modifiés ou créés

| Fichier | Rôle |
|---|---|
| `src/app/shared/models/audio-levels.model.ts` | niveaux en dBFS, sources de niveaux et de spectre |
| `src/app/shared/utils/audio-levels.ts` | dBFS, RMS, crête, inertie, trait de crête, saturation |
| `src/app/shared/utils/spectrum-bands.ts` | regroupement des bins FFT en bandes logarithmiques |
| `src/app/shared/utils/animation-loop.ts` | boucle `requestAnimationFrame`, taille du canvas |
| `src/app/shared/audio/stereo-analyser.ts` | splitter et analyseurs sur un point du graphe |
| `src/app/shared/services/output-analysis.service.ts` | analyse du bus master |
| `src/app/shared/services/playback-engine.service.ts` | bus master exposé (`output`) |
| `src/app/components/vu-meter/*`, `components/spectrum/*` | dessin des vu-mètres et du spectre |
| `src/app/components/studio-page/*` | intégration dans la barre de transport |
| fichiers `*.spec.ts` | tests |

## Ce que chaque membre sait expliquer sans l'agent

- Comment un `AnalyserNode` permet d'afficher un vu-mètre (échantillons) ou un spectre (FFT).
- Pourquoi un `ChannelSplitter` est nécessaire pour séparer gauche et droite.
- La différence entre RMS et crête, et ce que veut dire 0 dBFS.
- Pourquoi le spectre utilise une échelle logarithmique.
- Pourquoi la boucle d'animation est arrêtée à la destruction du composant.

# Rapport d'usage de l'IA - TP5 : entrée live (B4)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission B4 : choix de l'entrée audio, gestion du refus d'autorisation, chaîne d'entrée
(EQ, distorsion, delay) et écoute en direct, en réutilisant `AudioEffect` et le bouton
rotatif de Louis.

## Prompt principal

« Oui, lance B4 ».

## Plan proposé par l'agent

1. Lire l'architecture des effets (A3) et le rack, pour réutiliser plutôt que refaire.
2. Ajouter la distorsion et le delay au catalogue des effets.
3. Ranger la chaîne d'entrée dans le store sous un identifiant à part, pour que le rack
   existant la modifie sans changement.
4. Écrire le service d'entrée (autorisation, entrées, graphe, écoute), puis la zone du studio.
5. Tests, build, vérification dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 319 tests passent (+51). `npm run build` passe.
- Navigateur : vrai refus d'autorisation (le panneau navigateur bloque le micro), puis
  entrée simulée par une sinusoïde pour vérifier l'état actif, les niveaux, l'écoute, la
  distorsion (harmoniques visibles sur le spectre) et la coupure.
- Erreur trouvée pendant la vérification : le vu-mètre d'entrée restait à −60 dB. En
  sondant chaque nœud, l'agent a vu que le rebranchement de la chaîne débranchait aussi
  la branche du vu-mètre ; la chaîne a maintenant son propre nœud de départ.
- Mise en page : un grand vide sous la zone d'entrée venait de la grille du studio ; le
  studio est passé en colonne flexible.
- Test Spleeter (B1) au-dessus du délai de 5 s : mesuré seul (5,06 s), puis délai explicite.

## Vérifications réalisées par le binôme

- Essai dans Chrome avec un vrai micro : l'entrée fonctionne. Défaut relevé : après un
  changement d'entrée, la liste restait affichée sur « Par défaut ». L'agent l'a
  reproduit avec des entrées simulées (la sélection était posée avant l'arrivée des
  options), corrigé, et ajouté trois tests.
- Essayé ensuite avec une guitare sur la carte son, et débranchement de la carte son
  pendant l'utilisation : tout fonctionne.

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Un rack d'effets à part pour l'entrée | écartée : la chaîne rangée dans le store sous `LIVE_INPUT_ID` réutilise le rack de A3 tel quel |
| Garder le traitement de la voix du navigateur | écartée : annulation d'écho et gain automatique abîment le son d'un instrument |
| Écoute active par défaut | écartée : sans casque, larsen immédiat |
| Écoute branchée directement sur les haut-parleurs | écartée : elle passe par le bus master, donc par le volume général et les vu-mètres de sortie |
| Modifier `syncEffects` du moteur pour le partager | reportée : moins de risque de ne pas toucher au moteur de Louis ; fonction équivalente à part, à fusionner plus tard |
| Vu-mètre branché sur le gain qui sert aussi d'entrée à la chaîne | corrigée après essai : le rebranchement coupait le vu-mètre |

## Fichiers modifiés ou créés

| Fichier | Rôle |
|---|---|
| `src/app/shared/audio/effects/distortion-effect.ts`, `delay-effect.ts` | nouveaux effets |
| `src/app/shared/audio/effect-definitions.ts`, `models/audio-effect.model.ts` | catalogue : distorsion et delay |
| `src/app/shared/audio/effect-chain.ts`, `services/studio.store.ts` | chaîne de départ de l'entrée live |
| `src/app/shared/audio/effect-rack.ts` | branchement d'une chaîne d'effets |
| `src/app/shared/models/live-input.model.ts` | identifiant, état, entrées |
| `src/app/shared/services/live-input.service.ts` | capture, graphe, écoute, erreurs |
| `src/app/shared/utils/media-error.ts` | messages d'erreur de `getUserMedia` |
| `src/app/shared/services/playback-engine.service.ts` | `masterBus()` |
| `src/app/components/live-input-panel/*` | zone « Entrée live » |
| `src/app/components/studio-page/*` | zone en bas du studio, rack de l'entrée, colonne flexible |
| `src/app/shared/workers/stem-separation-strategies.spec.ts` | délai explicite d'un test lourd |
| fichiers `*.spec.ts` | tests |

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi l'entrée n'est demandée qu'au clic, et ce que donne un refus.
- L'ordre du graphe d'entrée et la place de l'EQ.
- Pourquoi désactiver l'annulation d'écho, et pourquoi l'écoute est coupée par défaut.
- Comment une boucle de réinjection est possible dans un delay Web Audio.
- Pourquoi l'écoute passe par le bus master (même horloge que la lecture).

# Rapport d'usage de l'IA - TP6 : enregistrement des prises (B5)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Mission B5 : enregistrer l'entrée live par-dessus le morceau (avec ou sans les effets),
ajouter la prise comme piste du studio, et la sauvegarder dans la bibliothèque, avec le
test backend du format `audio/webm`.

## Prompt principal

« lance B5 ».

## Plan proposé par l'agent

1. Lire l'upload existant, la liste des types MIME du backend et le modèle des pistes.
2. Exposer le son brut de l'entrée, à côté de la fin de chaîne déjà exposée en B4.
3. Écrire le service d'enregistrement : `MediaRecorder`, calage de la prise, envoi.
4. Ajouter REC et la liste des prises à la zone d'entrée.
5. Tests frontend et backend, build, vérification de bout en bout dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 356 tests frontend (+34), 14 tests backend (+3). `npm run build` passe.
- Navigateur, entrée simulée : calage mesuré sur la piste (premier son à 9,957 s pour
  un départ à 10 s), envoi réel à la bibliothèque puis lecture de la prise, puis
  suppression de cette piste d'essai.
- Erreur trouvée de bout en bout : le nom du fichier envoyé arrivait mal encodé (tiret
  long). Cause : Multer lit les noms de fichier en Latin-1. Correction : nom en ASCII,
  titre inchangé.
- Hypothèse fausse corrigée par un test : l'agent pensait que le backend refuserait
  `audio/webm;codecs=opus` ; le test a montré que Multer retire le paramètre.
- `mongoose.mongo.GridFSBucket` ne peut pas être remplacé (propriété en lecture seule) :
  le test backend remplace ses méthodes sur le prototype.

## Vérifications réalisées par le binôme

- Prise réelle au micro puis à la guitare, au casque : la prise tombe en place sur le
  morceau à l'oreille, et l'envoi à la bibliothèque fonctionne.
- Deux corrections demandées ensuite par Rémi : la prise arrivait un peu en retard, et une
  prise faite au ralenti ou transposée gardait ces réglages à la relecture. L'agent a
  fait de la prise une piste « libre » (position et vitesse d'enregistrement), jouée par
  le moteur sans Signalsmith, ajouté la latence d'entrée annoncée par Chrome et un
  décalage manuel par pas de 10 ms, reporté sur les prises suivantes. Vérifié avec
  l'entrée simulée : à +12 demi-tons, la prise reste à 330 Hz (mesuré : 328 Hz).

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Enregistrer en WAV | écartée : 10 Mo par minute, la limite de 25 Mo du backend serait vite atteinte |
| Lire la position avec `position()` | écartée : mise à jour toutes les 50 ms ; `positionNow()` lit l'horloge audio |
| Ne pas compenser la latence | écartée : la prise serait en retard de la latence de sortie |
| Modifier le backend pour accepter les types avec paramètres | inutile : Multer les retire déjà (vérifié par le test) |
| Garder le nom de fichier avec le tiret long | écartée après essai : mal encodé par Multer |
| Bloquer REC à une autre vitesse que 100 % | écartée : on peut vouloir s'enregistrer au ralenti ; un avertissement suffit |

## Fichiers modifiés ou créés

| Fichier | Rôle |
|---|---|
| `src/app/shared/services/recording.service.ts` | enregistrement, calage, envoi, nettoyage |
| `src/app/shared/models/recording.model.ts` | état, source, prise |
| `src/app/shared/utils/take-audio.ts` | format, nom de fichier, calage, latence |
| `src/app/shared/services/live-input.service.ts` | `dryOutput` (son brut) |
| `src/app/shared/services/playback-engine.service.ts` | `positionNow()` |
| `src/app/components/live-input-panel/*` | REC, source, prises, avertissement |
| `src/app/components/studio-page/*` | titre transmis, prises oubliées en quittant le studio |
| `backend/test/upload-webm.test.js` | test du format WebM |
| fichiers `*.spec.ts` | tests |

## Ce que chaque membre sait expliquer sans l'agent

- Comment `MediaRecorder` enregistre un nœud Web Audio (via `MediaStreamAudioDestinationNode`).
- Pourquoi la prise est en WebM/Opus plutôt qu'en WAV.
- Comment la prise est calée sur le morceau, et pourquoi on compense la latence.
- La différence entre une prise « avec effets » et « son brut ».
- Ce que le backend contrôle encore à l'envoi (authentification, type, taille).

# Rapport d'usage de l'IA - TP6 : fond animé WebGL (bonus)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Bonus du sujet : un fond animé WebGL qui réagit à la musique, avec butterchurn.

## Prompt principal

« lance le bonus » (dans la même demande que la refonte de l'interface).

## Plan proposé par l'agent

1. Lire l'API de butterchurn dans `node_modules` : création, branchement du son, presets.
2. Charger la bibliothèque à la demande derrière un `InjectionToken`, comme Signalsmith.
3. Écrire le service : boucle d'animation, taille, presets, suivi du bus master, nettoyage.
4. Composant de la scène, bouton dans le transport, tests, build, essai dans le navigateur.

## Vérifications réalisées par l'agent

- `npm test` : 376 tests frontend (+20). `npm run build` passe ; les deux bibliothèques
  sont dans des morceaux chargés à la demande.
- Lecture du code de butterchurn : son entrée audio est un `DelayNode` relié seulement à
  des analyseurs. Le brancher sur le bus master ne change donc pas le son.
- Navigateur : visuel affiché, réactif à la lecture, changement de preset, console vide.
- Erreur trouvée par les tests : le faux `requestAnimationFrame` jouait la mauvaise image,
  car Angular en demande aussi. Le test joue maintenant toutes les images en attente.

## Vérifications réalisées par le binôme

- Essai dans Chrome sur la machine de démo, en plein écran, pendant une lecture : fonctionne.

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Charger tous les packs de presets | écartée : plusieurs mégaoctets ; le pack minimal suffit |
| Dessiner à la pleine résolution de l'écran | écartée : rendu plafonné à 1 280 px de large, pour garder la lecture fluide |
| Créer le visualiseur dans le composant | écartée : les composants ne touchent pas au graphe audio |

## Fichiers modifiés ou créés

| Fichier | Rôle |
|---|---|
| `src/app/shared/audio/visualizer.ts` | chargement, types, taille du rendu |
| `src/app/shared/audio/butterchurn.d.ts` | types minimaux des bibliothèques |
| `src/app/shared/services/music-visualizer.service.ts` | visualiseur, boucle, presets |
| `src/app/components/visualizer/*` | scène et commandes |
| `src/app/components/studio-page/*` | bouton Visuel et scène |
| `angular.json`, `package.json` | dépendances CommonJS autorisées, butterchurn |

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi le visuel utilise WebGL plutôt qu'un canvas 2D.
- Où le visuel prend le son (bus master), et pourquoi il ne le modifie pas.
- Pourquoi la bibliothèque n'est chargée qu'au premier affichage.

# Rapport d'usage de l'IA - TP6 : refonte de l'interface (studio)

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Refaire l'interface et l'ergonomie pour que l'application ressemble à un vrai studio
(DAW), sans changer son fonctionnement.

## Prompt principal

« lance la refonte complète de l'ux et de l'ui pour le rendre comme un vrai studio ».

## Plan proposé par l'agent

1. Relever les classes, les libellés et les `aria-label` dont dépendent les tests, pour
   les garder.
2. Thème sombre : variables CSS et contrôles communs dans `styles.css` ; couleurs des
   canvas dans un fichier partagé.
3. Studio en plein écran : transport avec afficheur, règle de temps, pistes colorées,
   scène, dock, barre d'état.
4. Panneaux (entrée live, rack d'effets), bibliothèque et pages de compte.
5. Tests, build, essais dans le navigateur à plusieurs tailles d'écran.

## Vérifications réalisées par l'agent

- `npm test` : 390 tests frontend (+14). `npm run build` passe.
- Navigateur en 1024 × 768, 1440 × 900 et 375 px, avec une séparation réelle en mode
  Rapide, pour voir les quatre stems colorés et la progression dans la barre d'état.
- Erreurs trouvées et corrigées :
  - la zone des pistes ne s'étirait pas jusqu'en bas. Le sélecteur `.studio > *`,
    réécrit par l'encapsulation d'Angular, était plus fort que `.workspace` ;
  - sur téléphone, le nom de l'application chevauchait le menu ;
  - un test lourd (Spleeter) a dépassé son délai pendant qu'une séparation tournait
    dans le navigateur. Il passe une fois relancé seul : c'était un effet de la charge
    de la machine, pas une régression.

## Vérifications réalisées par le binôme

- Rémi a demandé que le visuel soit le fond de tout le studio, plutôt qu'une fenêtre à
  part, puis qu'il suive le son en pause. L'agent l'a d'abord figé sur sa dernière
  image ; Rémi a fait remarquer qu'un fond qui réagit au son devrait plutôt revenir à
  son état de base sans son. Version retenue : au repos, le visuel continue de tourner,
  calme et atténué (voir REPORT.md).
- Rémi a remarqué qu'après une vingtaine de secondes de pause, le visuel repartait d'un
  coup. L'agent en a trouvé la cause dans le code de butterchurn : sa moyenne à long
  terme s'éteint en silence, et sous 0,001 les niveaux sont forcés à 1. Correction : au
  repos, les niveaux restent à zéro et la moyenne est gardée (`calmWhenSilent`).
  Vérification par la luminosité du visuel, mesurée pendant 38 s de pause.
- Essais sur la machine de Louis et sur l'écran de démo, et plein écran du visuel dans
  Chrome : tout fonctionne.
- À faire : relecture du code par Louis, surtout du studio (A1 à A5).

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Visuel en fond derrière les pistes | d'abord écartée (lisibilité), puis adoptée à la demande de Rémi : panneaux semi-transparents, formes d'onde sur fond sombre |
| Flou derrière les panneaux (`backdrop-filter`) | écartée : recalculé à chaque image du visuel, sur tout le studio |
| Messages sous le titre, comme avant | écartée : la page sautait à chaque message ; une barre d'état fixe |
| Changer la structure des composants de Louis | écartée : refonte par le template et le CSS, fonctionnement inchangé |
| Afficher le temps au dixième de seconde | reportée : le format « 0:00 / 5:03 » est vérifié par les tests et lu par les lecteurs d'écran |

## Fichiers modifiés ou créés

| Fichier | Rôle |
|---|---|
| `src/styles.css` | thème sombre, variables, contrôles communs |
| `src/app/shared/utils/studio-theme.ts` | couleurs des canvas |
| `src/app/shared/utils/timeline-ticks.ts` | graduations de la règle de temps |
| `src/app/components/timeline-ruler/*` | règle de temps |
| `src/app/components/studio-page/*` | mise en page du studio, couleurs des pistes, barre d'état |
| `src/app/components/app/*` | barre de l'application |
| CSS des autres composants, `angular.json`, `index.html` | thème, Material sombre, titre |

## Ce que chaque membre sait expliquer sans l'agent

- Comment le thème passe par des variables CSS, et pourquoi les canvas ont leurs couleurs à part.
- Comment une piste reçoit sa couleur (`--track-color`) et comment la forme d'onde la lit.
- Comment la règle de temps choisit l'écart entre ses repères.

# Rapport d'usage de l'IA - Rendu : vidéo de démo et correctif B1

## Outil et modèle

Claude Code (application de bureau), modèle Claude Opus 5.5.

## Objectif

Rassembler la version finale sur `dev` et `main`, faire la vidéo de démonstration
(2 min au plus, sans voix) et corriger le bug de séparation trouvé en la préparant.

## Prompts principaux

- « Vas récupérer le travail final […] mets-le sur dev, fais un tag une fois que tu as
  vérifié que le site fonctionnait. »
- « Je dois maintenant faire la démo pour le rendu. Regarde les modalités de rendu […] »
- « Pourquoi le son ne semble pas être le vrai son produit par la démo ? »
- « Est-ce que c'est possible d'utiliser un vrai morceau, même open source ? »
- « Corriger le bug. »

## Plan proposé par l'agent

1. Comparer les branches : `dev-remi` contenait tout le travail. Fusion dans `dev`,
   build, tests et essai du site, puis tag `v1.0`.
2. Vidéo : Playwright pilote le site en local, avec des sous-titres par mission et un
   curseur visible ; capture des images par le protocole de Chrome, puis montage avec
   `ffmpeg`. L'attente de la séparation est accélérée et signalée à l'écran.
3. Entrée live sans carte son : Chromium lit un fichier audio à la place du micro
   (`--use-file-for-fake-audio-capture`).
4. Correctif B1 : relancer un bloc Spleeter avec une entrée atténuée quand un modèle
   renvoie des valeurs non finies.

## Vérifications réalisées par l'agent

- Avant le tag : 425 tests frontend, 14 tests backend, build, et essai du site
  (connexion, studio, lecture).
- Vidéo : synchronisation image et son mesurée au clic sur Lecture (0,15 s, la latence
  réelle de démarrage), niveaux sonores mesurés toutes les 5 s, relecture image par image.
- Bug B1 : le même morceau baissé de 6 dB se sépare. La cause est donc le niveau du
  signal, avec des modèles en demi-précision qui débordent au-delà de ±65 504.
- Après le correctif : 426 tests frontend, build, et « Saturday » à son niveau d'origine
  séparé en 120 s dans le navigateur.

## Vérifications réalisées par le binôme

- Louis a trouvé que le son de la première vidéo ne semblait pas réel. L'agent captait
  le son dans la page et l'avait retouché (normalisation, limiteur, −6 dB sur l'entrée
  live). Version retenue : la vraie sortie de Chromium, envoyée vers une sortie audio
  virtuelle (PulseAudio), sans retouche.
- Louis a demandé un vrai morceau sous licence libre plutôt que le fichier de test.
  C'est ce morceau, masterisé plus fort, qui a révélé le bug de B1.
- Louis a choisi de corriger le bug plutôt que de baisser le morceau pour la vidéo.
- Vidéo relue par Louis, puis hébergée sur <https://panfael.ovh/demo/>.

## Erreurs ou propositions rejetées

| Proposition | Décision et raison |
|---|---|
| Plugin DemoDay pour la vidéo | écarté : il ne fonctionne que sous macOS |
| Son capté dans la page et normalisé | rejeté par Louis : ce n'était plus le vrai son de l'application |
| Baisser « Saturday » de 6 dB pour la vidéo | écarté : le bug serait resté dans le rendu |
| Toujours atténuer l'entrée de Spleeter | écarté : on ne relance que si un modèle déborde, les morceaux qui passaient suivent le même chemin qu'avant |
| Retirer les mentions de l'IA dans toutes les branches | limité à `main` et `dev` à la demande de Louis, pour ne pas casser les branches de travail du binôme |

## Fichiers modifiés ou créés

| Fichier | Rôle |
|---|---|
| `frontend-starter/src/app/shared/workers/stem-separation-strategies.ts` | relance d'un bloc Spleeter avec une entrée atténuée |
| `frontend-starter/src/app/shared/workers/stem-separation-strategies.spec.ts` | test du débordement simulé et du nombre d'essais |
| `REPORT.md`, `README.md` | correctif B1, lien de la vidéo, groupe, fonctionnalités |
| `captures/a1-transport.png`, `separation-progression.png`, `stems-studio.png`, `brouillon.png` | preuves de A1, B1 et B2 |

Les scripts de la vidéo (Playwright et montage) ne sont pas dans le dépôt : ce sont des
outils de tournage, pas une partie de l'application.

## Preuves

- Vidéo : <https://panfael.ovh/demo/>. Musique : « Saturday » de Josh Woodward
  (joshwoodward.com), licence Creative Commons BY.

![Transport en lecture (A1)](captures/a1-transport.png)

![Séparation en cours (B1)](captures/separation-progression.png)

![Quatre stems dans le studio (B1)](captures/stems-studio.png)

![Brouillon rechargé à la réouverture (B2)](captures/brouillon.png)

## Ce que chaque membre sait expliquer sans l'agent

- Pourquoi un modèle en demi-précision peut renvoyer des infinis sur un morceau fort.
- Pourquoi atténuer l'entrée de Spleeter ne change pas les stems : les masques sont des
  rapports entre les quatre estimations, appliqués au spectrogramme d'origine.
- Pourquoi Demucs n'est pas concerné : il normalise son entrée (moyenne, écart-type).
- Comment Chromium peut simuler un micro avec un fichier audio, pour tester l'entrée live.
