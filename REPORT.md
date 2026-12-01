# Rapport TP4 — Studio audio

Vidéo de démonstration (2 min) : <https://panfael.ovh/demo/>. Version rendue : tag
`v1.0.1` sur `main`. Musique de la vidéo : « Saturday » de Josh Woodward
(joshwoodward.com), licence Creative Commons BY.

## Étape 0 — Squelette commun

### Fonctionnalités réalisées

- Modèles `StudioTrack` et `MixerState`.
- `AudioContextService` pour partager un unique `AudioContext`.
- `StudioStore` avec ajout et suppression de pistes.
- Route lazy et protégée `/studio/:id`.
- Chargement d’une piste depuis la bibliothèque, conversion en `ArrayBuffer`, puis décodage en `AudioBuffer`.
- Bouton « Ouvrir dans le studio » sur chaque piste.

### Choix techniques

- Un seul `AudioContext` est fourni par `AudioContextService`.
- L’état partagé des pistes est géré par `StudioStore` avec des Signals Angular.
- La page studio est chargée avec une route lazy et protégée par `authGuard`.
- Les composants ne communiquent pas directement avec `HttpClient` ou les détails
  de la Web Audio API : ces responsabilités sont placées dans les services.

### Tests et vérifications

- `npm test`
- `npm run build`

Résultats au dernier passage : 26 tests passent dans 8 fichiers ; le build Angular
passe avec une route lazy pour le studio.

## Mission B1 — Séparation IA des stems

### Objectif

Permettre à l’utilisateur de choisir entre deux traitements produisant les quatre
mêmes stems :

- `vocals` : voix ;
- `drums` : batterie ;
- `bass` : basse ;
- `other` : autres instruments.

Le mode **Rapide** utilise quatre modèles Spleeter spécialisés. Le mode **Qualité**
utilise le modèle monolithique Demucs v4.

### Fonctionnalités réalisées

- Sélecteur Rapide/Qualité dans la page studio.
- Service `StemSeparationService` avec Signals pour l’état, le message et la progression.
- Création et arrêt propre d’un Web Worker.
- Protocole de messages entre le thread Angular et le Worker.
- Pattern Strategy pour masquer les différences d’exécution des modèles :
  - `SpleeterStrategy` : quatre artefacts et quatre sessions ;
  - `DemucsStrategy` : un artefact et une session.
- Configuration des URLs des modèles de la release GitHub `v1.0-models`.
- Transfert des données audio sous forme de `Float32Array`.
- Ajout des quatre pistes normalisées au `StudioStore` après séparation.
- Gestion explicite des erreurs et absence de simulation silencieuse.

### Modèles utilisés

Mode Rapide :

- `vocals.fp16.onnx`
- `drums.fp16.onnx`
- `bass.fp16.onnx`
- `other.fp16.onnx`

Mode Qualité :

- `htdemucs.onnx`

Les modèles sont téléchargés depuis la release GitHub du projet et
`onnxruntime-web` est installé dans `frontend-starter`.
Les sessions ONNX sont créées dans le Worker et les modèles sont mis en cache dans
IndexedDB (`webjam-studio` / `onnx-models`).

### Choix techniques

Le Worker sélectionne une stratégie selon le mode choisi, charge les modèles
depuis IndexedDB ou la release GitHub, puis utilise le même contrat audio brut :

```text
loadModels()
separate({ sampleRate, channels })
    -> StemResult[]
```

Les sessions exposent leurs noms d'entrées et de sorties dans la progression afin
de valider le contrat réel des artefacts. Les `AudioBuffer` restent créés dans le
thread principal, et non dans le Worker.

Spleeter calcule une STFT, exécute les quatre réseaux, applique les masques
fréquentiels, puis effectue une iSTFT. Demucs exécute une session unique, dont le
tenseur de sortie contient les quatre pistes.

### Vérifications réalisées

- Tests B1 ciblés : 2 tests réussis.
- Suite frontend : 26 tests réussis dans 8 fichiers.
- `npm run build` réussi.
- `npm list onnxruntime-web --depth=0` confirme l’installation de
  `onnxruntime-web@1.30.0`.
- Les cinq URLs de release répondent en HTTP 200 ; les quatre modèles Rapide font
  environ 19,7 Mo chacun et Demucs environ 316 Mo.
- Les modèles Rapide exposent une entrée `x` et une sortie `y`, toutes deux en
  `float32`, de forme `[2, num_splits, 512, 1024]`. Une inférence de sonde avec
  `num_splits = 1` fonctionne et produit une sortie `[2, 1, 512, 1024]`.
- Le noyau STFT/iSTFT radix-2 utilise une fenêtre de Hann périodique, une FFT de
  4096, un hop de 1024 et un padding avant de 3072 échantillons.
- Le pipeline Spleeter Rapide exécute les quatre modèles sur les magnitudes
  stéréo, calcule les masques de ratio, étend les 1024 bins modélisés à 2049 par
  moyenne par trame, puis reconstruit les quatre stems par iSTFT.
- Le pipeline rééchantillonne les données décodées vers 44 100 Hz si le
  `AudioContext` du navigateur les a fournies en 48 000 Hz ou à une autre
  fréquence.
- L'inférence des quatre sessions est séquentielle pour limiter la pression
  mémoire du runtime WASM ; les sorties contenant des `NaN` ou des infinis sont
  refusées explicitement.
- La reconstruction STFT/iSTFT est vérifiée par un test frontend.
- Le build contient le Worker ONNX et les binaires WASM sous `ort/`.
- `git diff --check` réussi.
- Le navigateur signale également que la Content Security Policy (CSP) bloque
  l'utilisation de `eval` (voir « Diagnostic CSP » ci-dessous).

### Séparation par blocs et progression (correction du blocage à 30 %)

**Cause réelle du blocage à 30 %** : le Worker n'émettait plus aucun message entre
`30 %` (« Préparation de l'audio ») et `95 %`, car `strategy.separate()` faisait tout
en un seul appel synchrone-ou-presque : STFT de tout le morceau, un unique tenseur
`[2, splitCount, 512, 1024]`, quatre inférences, puis 8 iSTFT globales avec, pour
chaque bin de chaque trame, un recalcul des moyennes de 1024 valeurs (coût
quadratique en JS). Aucun callback de progression n'existait, d'où une barre figée,
et la mémoire (spectrogrammes complexes globaux + tenseurs complets) explosait sur
les morceaux longs.

**Fonctionnement actuel** (`SpleeterStrategy.separate`) :

- un bloc = au plus 512 trames = un « split » Spleeter (les splits sont indépendants
  dans le modèle, le découpage est donc mathématiquement équivalent au tenseur global) ;
- par bloc : STFT des seules trames du bloc (`stftRange`), tenseur `[2, 1, 512, 1024]`,
  inférence séquentielle des 4 modèles, masques de ratio (bins 1024-2048 = moyenne par
  trame), iSTFT par overlap-add (`overlapAddFrames`) dans des accumulateurs par stem/canal ;
- le chevauchement des fenêtres entre blocs est résolu par l'accumulation ; la
  normalisation par l'énergie de fenêtre (`accumulateWindowEnergy`) est appliquée une
  seule fois à la fin : pas de coupure, pas de double gain ;
- `input.dispose()` et `dispose()` de toutes les sorties ONNX sont appelés après chaque
  bloc (dans un `finally`) ; seuls les accumulateurs (taille du morceau) persistent ;
- le contrat est inchangé : stéréo, 44 100 Hz (vérification/rééchantillonnage conservés),
  FFT 4096, hop 1024, Hann périodique, padding avant 3072, phase STFT d'origine.

**Messages de progression** (monotones, 30 → 95 %, puis 97 % transfert, 100 % côté service) :
« Préparation de l'audio… » (30), « Audio prêt : N s, T trames, B bloc(s) » (33), puis pour
chaque bloc « Bloc i/B : STFT… », « préparation du tenseur d'entrée… », « inférence
vocals/drums/bass/other (k/4)… », « calcul des masques… », « iSTFT <stem> (canal c/2)… »,
puis « Assemblage du résultat… » (91-95). L'orchestration du Worker est extraite dans
`stem-separation-runner.ts` pour être testable ; les erreurs sont postées en message
`error` (et journalisées), sans repli silencieux. `worker.onerror` inclut maintenant
le message d'origine.

### Diagnostic CSP (`eval`)

- Aucune CSP n'est définie par le projet : ni dans `backend/src/app.js`, ni dans
  `index.html`, ni dans `angular.json` (pas de `headers`). Aucun `unsafe-eval` ajouté,
  la CSP n'a pas été modifiée.
- Le bundle de production ne contient aucun appel `eval(`. Le Worker contient un
  `new Function` dans le glue embind d'ONNX Runtime (builds JSEP/asyncify), ainsi que
  les `.mjs` `jsep`/`asyncify`/`jspi` copiés sous `/ort` ; le `.mjs` WASM de base
  utilisé (`executionProviders: ['wasm']`) n'en contient pas.
- Conclusion : le message provient très probablement des outils du navigateur
  (DevTools/extension évaluant du code dans une page ayant une CSP imposée par
  l'environnement) ou du chemin embind non emprunté par le provider `wasm`. **Non
  vérifié dans un navigateur par cet assistant** : à confirmer manuellement (voir
  procédure). Si le Worker charge les modèles et exécute les inférences (progression
  > 30 %), le message est non bloquant.

### Avertissements de `ng serve`

- Le build Angular de production n'émet aucun avertissement. En revanche, `ng serve`
  affichait « Prebundling has been configured but will not be used because scripts
  optimization is enabled » et un avertissement Vite « The above dynamic import cannot be
  analyzed » sur le `import()` d'ONNX Runtime. Cause : `angular.json` n'avait aucune
  configuration de build, donc le serveur de développement servait un build **optimisé** ;
  la minification supprimait le commentaire `/* @vite-ignore */` qu'ONNX Runtime place dans
  son `import()`. Correction : configurations `production` (défaut, inchangée) et
  `development` (sans optimisation) dans `angular.json`, et `serve` pointe sur
  `gpc:build:development`. Vérifié : le Worker et le prébundle ONNX sont servis sans
  aucun avertissement. Ce message n'était qu'un avertissement, jamais une erreur.

### Mode Qualité (Demucs)

- Contrat lu sur le vrai modèle : entrée `mix` `[1, 2, 343980]` (7,8 s à 44 100 Hz),
  sortie `stems` `[1, 4, 2, 343980]`. La taille du segment est imposée par le modèle.
- Ordre des sorties utilisé : `drums`, `bass`, `other`, `vocals`. L'essai de l'agent sur
  un sinus n'a confirmé que la position de `other`.
- Le morceau entier est traité par segments avec 25 % de chevauchement et un fondu
  triangulaire. Le signal est normalisé avant l'inférence, puis dénormalisé.
- Le contrat est vérifié sur les métadonnées, sans inférence de sonde (trop coûteuse).
- `std::bad_alloc` à la création de la session : reproduit en Node. L'optimisation de
  graphe d'ONNX Runtime fait dépasser la mémoire WASM. La session Demucs est créée avec
  `graphOptimizationLevel: 'disabled'`, sans arène ni motif mémoire. En Node : environ
  1,4 Go au chargement et 20 s par segment. Spleeter garde les réglages par défaut.
- Vérifié dans le navigateur par le binôme après la correction.

### Écoute temporaire des pistes

- `TrackPreviewService` joue une seule piste à la fois, avec une barre de position pour
  se déplacer. La lecture s'arrête quand on quitte le studio.
- Solution provisoire, à retirer quand le moteur de lecture de la mission A1 existera.
- Le `StudioStore` est vidé à l'ouverture et à la fermeture du studio : seul le morceau
  ouvert est affiché.

### Optimisations mémoire

- Fin de séparation (Spleeter et Demucs) : normalisation sur place dans les
  accumulateurs, sans seconde copie complète du morceau.
- Studio : suppression de la copie intermédiaire avant `AudioBuffer.copyToChannel`.
- Brouillon : les `Float32` d'origine sont libérés stem par stem pendant l'encodage.
- Le gain n'a pas été mesuré dans le navigateur.

### Mission B2 — Brouillon de stems dans le navigateur

- Après une séparation réussie, les quatre stems (PCM 16 bits par canal) sont
  enregistrés dans IndexedDB (base `webjam-studio`, magasin `stem-drafts`),
  **un brouillon par identifiant de piste** : une nouvelle séparation du même morceau
  remplace le précédent.
- À l'ouverture du studio d'un morceau, le brouillon est rechargé automatiquement et les
  quatre stems sont ajoutés au `StudioStore` sans relancer le Worker. Le studio affiche
  « Brouillon enregistré dans ce navigateur (mode, date) » et un bouton
  « Supprimer le brouillon », qui efface l'entrée IndexedDB et retire les stems du studio.
- La base passe en version 3 (`shared/storage/studio-db.ts`) : le magasin des modèles ONNX
  est conservé, le magasin des brouillons et son index `savedAt` sont créés à la mise à
  jour. Le thread principal (`StemDraftStorage`) et le Worker (`model-cache.ts`)
  partagent cette seule définition.
- Les erreurs (IndexedDB indisponible, quota dépassé, brouillon illisible) sont affichées
  dans le studio et journalisées ; la séparation reste utilisable. Si la suppression
  échoue, les stems restent affichés. Pas de repli silencieux.
- Garde-fous : l'état du morceau précédent est remis à zéro à l'ouverture
  (`StemSeparationService.reset()`), et une lecture ou écriture de brouillon qui se termine
  après un changement de morceau n'affecte pas le studio ouvert.
- Taille : les stems sont compactés en PCM 16 bits avec un facteur d'échelle par canal
  (`stem-draft-codec.ts`), soit environ 170 Mo pour 4 minutes de musique stéréo (le
  premier essai en `Float32` donnait `QuotaExceededError`, ~340 Mo). La perte est
  inférieure à la quantification 16 bits.
- Limite : au plus 3 brouillons (`MAX_DRAFTS`). À l'enregistrement du suivant, le plus
  ancien est supprimé (index `savedAt`) et le studio en informe
  l'utilisateur. Avant d'écrire, `navigator.storage.estimate()` est comparé à la taille
  nécessaire : le message d'erreur indique les Mo nécessaires et disponibles. Le brouillon
  reste local à ce navigateur ; un stockage serveur (GridFS) a été envisagé puis écarté
  pour l'instant (limite de 25 Mo par fichier, quota du cluster Atlas, modification du
  backend et de `API_CONTRACT.md`).
- Tests : rechargement, absence de brouillon, changement de morceau pendant la lecture,
  erreur de lecture, suppression (et échec de suppression), remise à zéro, codec 16 bits,
  limite de 3 brouillons, quota dépassé, vérification de l'espace. La couche
  IndexedDB elle-même n'est pas testée en environnement simulé (à vérifier à la main).

### Pistes orphelines et proxy des modèles (backend)

- Le message de l'erreur `500` à la suppression annonçait à tort que la métadonnée était
  supprimée. Il indique maintenant que la piste est conservée.
- La page bibliothèque ne traite plus de `410` à la suppression, que le backend ne
  renvoie plus (il répond `204` pour une piste orpheline).
- Tests ajoutés (`backend/test/models-orphans.test.js`), sans MongoDB ni accès à GitHub :
  proxy des modèles (nom refusé, relais, `502`, `500`), piste orpheline (`410` à la
  lecture, `204` à la suppression), propriété, JWT absent et échec GridFS.

### État actuel et limites

Les modes Rapide et Qualité sont implémentés et ont été vérifiés dans le navigateur par
le binôme. Les stems du mode Rapide ont été validés à l'écoute sur un morceau long.

Vérifié ensuite à la main par le binôme : le message CSP `eval` en fenêtre privée sans
extensions est non bloquant ; le brouillon se recharge, se supprime, et la limite de 3
brouillons est respectée.

Captures d'écran de preuve : `captures/separation-progression.png`,
`captures/stems-studio.png` et `captures/brouillon.png` (voir `RAPPORT_IA_MODELE.md`).

Limites :

- les tests utilisent des sessions ONNX simulées, pas les vrais modèles ;
- la couche IndexedDB n'est pas testée en environnement simulé ;
- la mémoire utilisée reste proportionnelle à la durée du morceau ;
- le mode Qualité est lent et gourmand en mémoire ;
- le rééchantillonnage est linéaire, sans filtre anti-repliement ;
- le brouillon est local à un navigateur ;
- **un morceau long dépasse la taille d'un brouillon** : pour un morceau de 5 min, le
  brouillon fait 214 Mo, alors qu'IndexedDB accepte au plus 133 Mo par valeur dans le
  navigateur de l'essai (Chromium). Il n'est donc pas enregistré : les stems restent
  utilisables pendant la séance, mais sont perdus à la réouverture du morceau, et un
  message l'explique dans la barre d'état. Correction possible, laissée de côté pour
  l'instant : découper le brouillon en plusieurs valeurs, ou le compresser ;
- l'écoute porte sur une seule piste à la fois.

Au dernier passage : frontend, 75 tests réussis dans 13 fichiers en une seule commande
`npm test`, et build réussi ; backend, 11 tests réussis. Les chiffres cités plus haut dans
« Vérifications réalisées » datent du début de la mission.

### Utilisation de l’assistant IA

L’assistant a été utilisé pour :

- vérifier la présence du socle commun ;
- concevoir le découpage B1 ;
- comparer les stratégies d’exécution Demucs et Spleeter ;
- mettre en place le pattern Strategy ;
- intégrer les URLs des modèles de la release ;
- installer `onnxruntime-web` ;
- proposer les tests et vérifier le build ;
- corriger le blocage à 30 % avec un traitement par blocs ;
- inspecter le modèle Demucs et implémenter le mode Qualité ;
- diagnostiquer `std::bad_alloc`, `QuotaExceededError` et les avertissements de `ng serve` ;
- implémenter le brouillon de stems et réduire la consommation de mémoire.

Les décisions retenues et les limites techniques ont été conservées dans
`RAPPORT_IA_MODELE.md`.

## Mission A1 — Moteur de lecture et transport

### Objectif

Lire toutes les pistes du studio en même temps (original, stems, plus tard les
prises), avec Lecture, Pause, Stop, l'affichage de la position, et une forme
d'onde cliquable pour se déplacer dans le morceau.

### Fonctionnalités réalisées

- Barre de transport : Lecture/Pause, Stop, temps écoulé et durée totale.
- Une forme d'onde par piste, sur la même échelle de temps, avec une tête de lecture.
- Clic sur une forme d'onde : la lecture se déplace à cet endroit, qu'elle soit en cours ou en pause.
- Clavier : Espace lance ou met en pause (sauf dans un champ ou sur un bouton) ;
  sur une forme d'onde, flèches ±5 s, Début et Fin.
- Une piste ajoutée pendant la lecture (stems de B1, prises de B5) démarre
  aussitôt, synchronisée avec les autres.
- Fin du morceau : arrêt et retour au début.
- L'écoute d'une seule piste (bouton « Seule », service de B1) et la lecture
  complète s'excluent : lancer l'une coupe l'autre.
- Quand les stems arrivent (séparation ou brouillon rechargé), la piste
  originale est **coupée** automatiquement : les quatre stems additionnés redonnent
  déjà le morceau, et jouer aussi l'original doublait le son. Elle est grisée avec
  un badge « Coupée ».

### Choix techniques

- `PlaybackEngineService` (`shared/services`) : une `AudioBufferSourceNode` par
  piste, toutes démarrées avec `start(when, offset)` au **même instant `when`** de
  l'horloge de l'`AudioContext` (50 ms dans le futur). C'est ce qui garantit la
  synchronisation, au sample près.
- Une source ne peut démarrer qu'une fois : pause, déplacement et changement de
  pistes arrêtent les sources et en recréent de nouvelles à la bonne position.
- La position est calculée depuis `context.currentTime`, pas en comptant des
  intervalles de minuteur. Le minuteur (50 ms) sert seulement à rafraîchir l'affichage.
- L'état du transport (`isPlaying`, `position`) est rangé dans
  `StudioStore.mixer`, le point de contact prévu entre A et B. Ajout de
  `StudioStore.updateMixer()`.
- Chaque source passe par **son propre `GainNode`**, puis par un `GainNode`
  maître commun. Une piste coupée a un gain de 0 : mute et solo s'appliquent
  pendant la lecture sans la relancer. C'est la base du volume par piste de A2.
- `audibleTrackIds()` (`shared/utils`) : fonction pure qui calcule les pistes
  audibles à partir de `mutedTrackIds` et `soloTrackIds` du `StudioStore`
  (s'il y a au moins un solo, seules les pistes en solo sont audibles). Les boutons
  M/S de A2 n'auront qu'à modifier ces listes.
- Le mute automatique de l'original ne se fait qu'à l'arrivée des premiers stems :
  si l'utilisateur le réactive, une prise ajoutée ensuite ne le recoupe pas.
- Un compteur de démarrage annule un `play()` encore en attente de
  `context.resume()` si l'utilisateur fait pause ou stop entre-temps.
- `computePeaks()` (`shared/utils`) : fonction pure qui résume un `AudioBuffer`
  en 1000 tranches min/max sur tous les canaux. Elle est calculée une fois par
  piste (`computed`) et testable sans navigateur.
- `WaveformComponent` : dessin sur `<canvas>` (`afterRenderEffect`, redessiné
  au redimensionnement), tête de lecture en CSS. C'est un vrai contrôle
  `role="slider"` avec `aria-valuetext`. Le composant **émet** la position
  voulue ; c'est le moteur qui l'applique.

### Tests et vérifications

- 40 nouveaux tests : `playback-engine.service.spec.ts` (19, dont mute/solo),
  `audible-tracks.spec.ts` (5), `waveform-peaks.spec.ts` (5), `waveform.spec.ts` (6),
  `studio-page.spec.ts` (+5).
  Ils vérifient notamment le départ commun de toutes les sources, la reprise
  après pause, les bornes du déplacement, la fin du morceau, une piste ajoutée
  pendant la lecture, l'annulation d'un démarrage et l'erreur Web Audio.
- `npm test` : 115 tests passent dans 17 fichiers. `npm run build` passe.
- Navigateur : lecture, avancement de la tête de lecture, clic au milieu de la
  forme d'onde (1:13 sur 2:26), pause avec Espace sans défilement de la page,
  flèche droite +5 s, Début.
- Navigateur, après une séparation en mode Rapide : l'original est marqué
  « Coupée », les quatre stems sont lus ensemble avec la même tête de lecture.

### Limites et suites

- Les boutons Mute/Solo et le volume par piste restent à faire (A2) : pour
  l'instant, l'original coupé ne peut pas être réactivé depuis l'interface. Le
  bouton « Seule » de B1 pourra alors être remplacé par le solo.
- Mode Qualité dans le navigateur intégré de l'application Claude : le Worker
  meurt sans message pendant le chargement de Demucs (la mémoire monte à 1,3 Go
  puis retombe), et la progression reste bloquée à 5 %. Il fonctionne dans un
  navigateur classique. Point à remonter à B1 : aucun délai maximal ne détecte un
  Worker mort.
- ~~Recharger directement une URL `/studio/…` donne une page blanche.~~ **Corrigé**
  (branche `fix/base-href`) : `src/index.html` n'avait pas de `<base href="/">`, donc
  le navigateur cherchait `styles.css` et les scripts sous `/studio/`. Vérifié en
  rechargeant la page du studio : plus aucun fichier demandé sous `/studio/`.

## Mission A2 — Console de mixage

### Objectif

Régler chaque piste comme sur une table de mixage : volume, balance gauche/droite,
mute et solo, avec un bouton rotatif réutilisable (il servira aussi aux effets de
A3 et à l'entrée live de B4).

### Fonctionnalités réalisées

- Sur chaque piste : boutons **M** (mute) et **S** (solo), bouton rotatif
  **Volume** (0 à 150 %) et **Balance** (G 100 à D 100).
- Bouton rotatif **Général** (volume du bus maître) dans la barre de transport.
- Plusieurs pistes peuvent être en solo en même temps. S'il y a au moins un solo,
  seules les pistes en solo sont entendues.
- Tous les réglages s'appliquent **pendant la lecture**, sans la relancer.
- Une piste qu'on n'entend pas (coupée ou hors solo) a sa forme d'onde grisée.
  L'original, coupé à l'arrivée des stems (A1), peut maintenant être réactivé avec M.
- Le bouton « Seule » de B1 et son `TrackPreviewService` sont supprimés : le solo
  fait la même chose, en restant synchronisé avec le reste du morceau.

### Choix techniques

- `KnobComponent` (`components/knob`) : `model()` pour la valeur (`[(value)]`).
  C'est un vrai contrôle `role="slider"` avec `aria-valuetext` (« 50 % », « G 30 ») et
  un nom accessible complet (« Volume de Voix »).
  - Souris ou doigt : glisser verticalement (Maj = réglage fin), avec `setPointerCapture`.
  - Clavier : flèches, Page haut/bas, Début, Fin.
  - Double-clic ou Retour arrière : valeur par défaut.
  - Mode `bipolar` pour la balance : l'arc part du centre.
- Graphe d'une piste : `source → GainNode (volume) → StereoPannerNode (balance) → master`.
  Le gain vaut `volume` si la piste est audible, 0 sinon.
- L'état vit dans `StudioStore.mixer` : `trackVolumes` et `trackPans` (absents =
  100 % et centre), `mutedTrackIds`, `soloTrackIds`, `masterVolume`. Le store a les
  actions `toggleMute`, `toggleSolo`, `setTrackVolume`, `setTrackPan` et
  `setMasterVolume`. Les valeurs sont bornées, et `removeTrack` nettoie les réglages.
- Le moteur calcule `channelSettings` (un `computed` qui ne change que si un réglage
  change, pas à chaque rafraîchissement de la position) et un `effect` applique les
  valeurs aux nœuds.
- Les changements passent par `setTargetAtTime` (constante de 15 ms) : un saut
  brutal de gain s'entend comme un clic.

### Tests et vérifications

- Nouveaux tests : `knob.spec.ts` (8), `mixer-format.spec.ts` (3),
  `studio.store.spec.ts` (+3), `playback-engine.service.spec.ts` (+5, et le test du
  graphe vérifie maintenant gain → balance → master), `studio-page.spec.ts` (+4).
  Les 8 tests de `TrackPreviewService` sont partis avec le service.
- `npm test` : 130 tests passent dans 18 fichiers. `npm run build` passe.
- Navigateur, pendant la lecture des 4 stems :
  - Solo sur Basse : seul ce stem garde un gain de 1 et les autres formes d'onde sont grisées.
  - Voix réglée à 50 % et Batterie à G 60 au clavier, sans relancer la lecture.
  - Balance glissée à la souris jusqu'à D 74.
  - Affichage mobile (375 px) sans défilement horizontal.

### Limites et suites

- Pas encore d'indicateur de niveau : les vu-mètres sont la mission B3.
- Les réglages ne sont pas sauvegardés : ils sont perdus en quittant le studio.

## Mission A3 — Chaîne d'effets

### Objectif

Donner à chaque piste une chaîne d'effets modulaire, avec l'EQ graphique toujours en
tête (cahier des charges), puis un filtre, un compresseur et une reverb, que l'on peut
ajouter, retirer, réordonner et régler pendant la lecture.

### Fonctionnalités réalisées

- Bouton **FX** sur chaque piste : il ouvre le panneau d'effets de la piste et la met en évidence.
- **EQ graphique** à 7 bandes (plateau 60 Hz ; cloches 150 Hz, 400 Hz, 1 kHz, 2,5 kHz,
  6 kHz ; plateau 12 kHz ; ±12 dB). Sa courbe est **éditable** : on glisse les poignées
  ou on utilise le clavier. Toujours en première position ; on ne peut ni le retirer
  ni le déplacer.
- **Filtre** passe-bas (coupure en Hz sur une échelle logarithmique, résonance).
- **Compresseur** (seuil, ratio, attaque, relâche, gain de compensation).
- **Reverb** à convolution (mélange, durée).
- Pour chaque effet : Actif/Inactif (contournement), ↑/↓ pour changer l'ordre,
  ↺ pour réinitialiser, ✕ pour retirer.
- Tout s'applique **en direct**, sans relancer la lecture.

### Choix techniques

- **Interface `AudioEffect`** (`shared/models/audio-effect.model.ts`) :
  `{ id, type, input, output, update(params, bypass), dispose() }`. Les effets se
  chaînent tous de la même façon (`précédent.output → effet.input`). Rémi pourra
  réutiliser ce format pour la chaîne d'entrée live (B4).
- `BaseEffect` gère l'entrée, la sortie et le contournement
  (`input → output` direct quand l'effet est inactif). Chaque effet ne décrit que son
  traitement : `EqEffect` (7 `BiquadFilterNode` en série), `FilterEffect`,
  `CompressorEffect` (`DynamicsCompressorNode` + gain), `ReverbEffect`
  (`ConvolverNode` avec une réponse impulsionnelle synthétique, et un mélange
  direct/réverbéré à puissance constante).
- **Catalogue** `EFFECT_DEFINITIONS` : libellé, paramètres (bornes, pas, unité,
  valeur par défaut) et fabrique de chaque effet. L'interface (boutons rotatifs) et
  le store (bornes) lisent ces mêmes descriptions.
- **État** : `StudioStore.effects` (Signal séparé de `mixer`, qui change à chaque
  rafraîchissement de la position). Les règles de la chaîne sont des fonctions pures
  (`shared/audio/effect-chain.ts`) : l'EQ reste en tête, les paramètres sont bornés,
  et la chaîne d'origine n'est jamais modifiée.
- **Moteur** : graphe d'une piste =
  `source → entrée → EQ → effets → volume → balance → master`.
  - Les canaux sont maintenant **persistants** : seules les sources sont recréées à
    chaque lecture ou déplacement. La reverb ne recalcule donc pas sa réponse
    impulsionnelle à chaque clic, et sa queue continue après une pause.
  - `syncEffects` crée les effets ajoutés, débranche les effets retirés, applique les
    réglages, et ne rebranche la chaîne que si la liste ou l'ordre change.
- **Courbe de l'EQ** : calculée en TypeScript avec les formules de l'« Audio EQ
  Cookbook », celles du `BiquadFilterNode`. Elle est testable sans navigateur. Les
  poignées sont des `role="slider"` (flèches ±0,5 dB, Page ±3 dB, Retour arrière = 0).
- Bouton rotatif : nouvelle option `logarithmic` pour les fréquences (chaque octave
  occupe la même course).
- Les changements de paramètres sont lissés (`setTargetAtTime`) pour éviter les clics.

### Tests et vérifications

- Nouveaux tests :
  - `effect-chain.spec.ts` (9) : règles de la chaîne.
  - `eq-response.spec.ts` (7) : courbe plate, cloche ±6 dB, plateaux, addition des bandes.
  - `effects.spec.ts` (10) : branchements réels de chaque effet, contournement,
    conversions ms → s et dB → gain, mélange à puissance constante, réponse
    impulsionnelle recalculée seulement si la durée change.
  - `eq-curve.spec.ts` (5) et `effects-panel.spec.ts` (5).
  - `knob.spec.ts` (+2, échelle log), `studio.store.spec.ts` (+2),
    `playback-engine.service.spec.ts` (+5 : EQ avant le volume, canaux conservés
    pendant un déplacement, effet ajouté sans relancer, réglage en direct, piste
    retirée débranchée), `studio-page.spec.ts` (+1, bouton FX).
- `npm test` : 176 tests passent dans 23 fichiers. `npm run build` passe.
- Navigateur, pendant la lecture des stems (aucune source relancée) :
  - EQ de Voix à +7 dB à 1 kHz au clavier, poignée 150 Hz glissée à la souris jusqu'à -10,5 dB.
  - Filtre puis Reverb ajoutés : chaîne `eq → filter → reverb` dans les nœuds Web Audio.
- Défaut corrigé pendant la vérification : le titre du panneau était dans une balise
  `<header>`, stylée globalement comme la barre du site.

### Limites et suites

- Le filtre est seulement passe-bas (pas de passe-haut ni de passe-bande).
- Pas d'indicateur de réduction de gain sur le compresseur.
- Les réglages d'effets ne sont pas sauvegardés en quittant le studio.

## Mission A4 — Boucle A/B

### Objectif

Travailler un passage : le délimiter sur la forme d'onde et le faire tourner en
boucle, sans coupure ni décalage entre les pistes.

### Fonctionnalités réalisées

- **Glisser** sur une forme d'onde dessine la région A–B et active la boucle. La région
  apparaît sur toutes les pistes, avec les repères A et B. Un simple clic déplace
  toujours la lecture.
- Barre de transport :
  - **🔁 Boucle** active ou coupe la boucle (la région reste dessinée, plus pâle) ;
  - **A** et **B** placent un bord sur la position de lecture, ce qui permet de tout faire au clavier ;
  - les bords sont affichés au dixième de seconde (« 0:28.9 → 0:39.6 ») ;
  - **✕** efface la boucle.
- Lecture qui part avant A : elle joue jusqu'à B puis boucle. Lecture qui part après B :
  elle va jusqu'à la fin, comme dans un séquenceur.
- Boucle posée pendant la lecture : elle s'applique tout de suite. Si la tête de
  lecture est déjà après B, la lecture revient à A.

### Choix techniques

- **Boucle native** : `source.loop`, `loopStart` et `loopEnd` de chaque
  `AudioBufferSourceNode`. Le navigateur revient à A au sample près : il n'y a ni
  coupure ni dérive. Comme toutes les sources ont les mêmes A et B et le même instant
  de départ, elles restent synchronisées.
- Activer, déplacer ou couper la boucle pendant la lecture modifie ces propriétés
  sur les sources en cours, **sans les recréer**. Le point de départ du calcul de
  position est simplement recalé.
- Position : `loopedPosition(départ + temps écoulé, boucle)`, une fonction pure. Passé
  B, on repart de A (modulo la longueur de la boucle). La fin du morceau n'arrête plus
  la lecture quand une boucle est active.
- État : `MixerState.loop` (région) et `loopEnabled`. Actions du store : `setLoop`,
  `setLoopPoint`, `toggleLoop`, `clearLoop`. Les règles sont dans
  `shared/utils/loop-region.ts` : A remis avant B, bornes du morceau, longueur
  minimale de 0,1 s.
- Forme d'onde : un glissement de plus de 4 px dessine une région, sinon c'est un
  clic. Le clic qui suit un glissement est ignoré pour ne pas déplacer la lecture.

### Tests et vérifications

- Nouveaux tests :
  - `loop-region.spec.ts` (10) ;
  - `playback-engine.service.spec.ts` (+7) : propriétés natives des sources, retour à
    A, départ avant A ou après B, activation et désactivation en direct sans relancer,
    boucle posée avant la tête de lecture ;
  - `studio.store.spec.ts` (+2), `waveform.spec.ts` (+3, glissement contre clic,
    dessin de la région), `studio-page.spec.ts` (+3, boutons A, B, Boucle, ✕).
- `npm test` : 200 tests passent dans 24 fichiers. `npm run build` passe.
- Deux défauts trouvés par les tests et corrigés :
  - un effet Angular traité après le lancement de la lecture faisait croire à une
    boucle « posée avant la tête de lecture » ;
  - couper la boucle dans les 50 ms avant le départ commun décalait la position de 50 ms.
- Navigateur, sur les 5 pistes de « iphone coupi.mp3 » :
  - boucle dessinée à la souris (0:28.9 → 0:39.6), visible sur toutes les pistes ;
  - lecture lancée 2,5 s avant B : position relevée toutes les 0,5 s,
    `… 39.13 → 39.63 → 29.38 → 29.88 …`. Les 5 sources ont `loop = true` avec les mêmes bords ;
  - boucle coupée pendant la lecture : mêmes sources, `loop = false`, et la lecture
    dépasse B (39.45 → 41.45).

### Limites

- Une piste plus courte que la fin de la boucle (une prise courte, par exemple)
  bouclerait à sa propre fin, car le navigateur borne `loopEnd` à la durée du buffer.
  Les stems ont tous la même durée que l'original, donc le cas ne se présente pas encore.
- On ne peut pas encore attraper un bord A ou B à la souris pour l'ajuster ; on
  redessine la région ou on utilise les boutons A et B.

## Mission A5 — Vitesse et tonalité

### Objectif

Ralentir ou accélérer le morceau sans changer sa hauteur, et le transposer sans
changer sa vitesse, pour travailler un passage difficile ou jouer dans une autre tonalité.

### Fonctionnalités réalisées

- Bouton rotatif **Vitesse** (50 à 150 %, par pas de 5 %) et bouton **Tonalité**
  (−12 à +12 demi-tons) dans la barre de transport. Un double-clic revient à 100 % / 0.
- Les deux réglages s'appliquent **pendant la lecture**, sans coupure, et fonctionnent
  avec la boucle A–B, le mute/solo, le volume, la balance et les effets.
- Au premier changement, le message « Préparation de la vitesse et de la tonalité… »
  s'affiche pendant le chargement (0,4 s mesurées).

### Choix techniques

- **Pourquoi pas `playbackRate`** : changer la vitesse d'une `AudioBufferSourceNode`
  lit les échantillons plus vite, ce qui monte aussi la hauteur (effet « disque
  accéléré »). Un *time-stretch* découpe le son en courts blocs qu'il recolle avec un
  autre espacement ; le *pitch-shift* change la hauteur de chaque bloc. Les deux
  deviennent indépendants.
- **Signalsmith Stretch** (`signalsmith-stretch` 1.3.2, licence MIT) : un
  `AudioWorkletNode` qui exécute la bibliothèque C++ compilée en WASM. Il garde sa
  propre copie des échantillons (`addBuffers`) et les joue lui-même ; on programme ses
  changements avec `schedule({ output, input, rate, semitones, loopStart, loopEnd })`.
- **Deux modes de lecture** dans `PlaybackEngineService` :
  - à 100 % sans transposition : les `AudioBufferSourceNode` natives (A1–A4), exactes
    et sans coût ;
  - sinon : un lecteur Signalsmith par piste, branché à l'entrée du même canal
    (effets, volume, balance).
  Changer de mode pendant la lecture relance les pistes à la même position. Changer
  la vitesse ou la tonalité en mode Signalsmith reprogramme les lecteurs en direct,
  sans les recréer.
- **Synchronisation** : tous les lecteurs reçoivent le même instant `output`, la même
  position `input` et la même vitesse. Le départ est programmé au moins au retard
  annoncé par `latency()` (0,12 s), pour que la bibliothèque compense son retard.
- **Piège trouvé dans le code de la bibliothèque** : `schedule()` remplace les
  changements programmés à partir de « maintenant », pas à partir de `output`. Un
  redémarrage effaçait donc l'arrêt de la lecture précédente, et l'ancienne position
  continuait ~0,1 s. Le départ passe aussi `outputTime: when`.
- **Boucle** : transmise aux lecteurs (`loopStart`/`loopEnd`). Comme Signalsmith
  boucle aussi quand on part après B, la boucle n'est transmise que si la lecture
  part avant B, comme en A4.
- **Position** : `départ + temps écoulé × vitesse`, puis la règle de la boucle.
- **Chargement à la demande** : `import('signalsmith-stretch')` dans un jeton
  d'injection `STRETCH_FACTORY`. Le WASM est dans un chunk séparé (99 Ko, 38 Ko
  compressés), chargé au premier réglage. Les tests fournissent une fausse fabrique.
  La bibliothèque n'a pas de types : déclaration minimale dans
  `shared/audio/signalsmith-stretch.d.ts`.
- Un lecteur par piste, créé une fois puis réutilisé : seuls les changements de
  position sont reprogrammés. Une piste remplacée (même identifiant, nouveau son)
  recharge ses échantillons.

### Tests et vérifications

- Nouveaux tests :
  - `playback-engine.service.spec.ts` (+10) : sources natives à 100 % ; lecteurs
    Signalsmith programmés au même instant, avec `outputTime` ; échantillons transmis
    et branchement sur le canal ; position à la bonne vitesse ; changement en direct
    sans recréer ; retour au natif à la même position ; lecteurs gardés d'un
    déplacement à l'autre ; boucle transmise ; indicateur de préparation ; échec de
    chargement puis nouvel essai ;
  - `studio.store.spec.ts` (+1), `mixer-format.spec.ts` (+2), `studio-page.spec.ts` (+1).
- `npm test` : 214 tests passent dans 24 fichiers. `npm run build` passe.
- Navigateur, sur les 5 pistes, avec la vraie bibliothèque :
  - à 80 % et +2 demi-tons : 5 lecteurs Signalsmith et aucune source native ; niveau
    de sortie mesuré par un `AnalyserNode` (RMS 0,10, donc du son) ; position mesurée
    à 0,804 s par seconde ; position interne du worklet cohérente (22,79 s contre 22,73 s) ;
  - passage à 120 % en direct : mêmes 5 lecteurs, vitesse mesurée 1,2 ;
  - retour à 100 % / 0 : 5 sources natives, vitesse mesurée 0,993 ;
  - boucle 28,9 → 39,6 s à 80 % : la position passe de 39,54 à 29,24 s.

### Limites

- Chaque lecteur garde une copie des échantillons de sa piste : la mémoire utilisée
  double quand la vitesse ou la tonalité est modifiée.
- Le time-stretch a un léger « grain » aux vitesses extrêmes ; c'est attendu.
- Le passage entre le mode natif et Signalsmith relance la lecture : on entend une
  courte reprise (~0,1 s) au moment du changement.

## Mise en page du studio sur une seule page

### Objectif

Retrouver la disposition prévue dans `PLAN_PROJET.md` : tout le studio visible d'un
coup d'œil, comme dans un logiciel de musique, au lieu d'une longue page à faire défiler.

### Disposition

```text
┌──────────────────────────────────────────────────────────────────────┐
│ ← Bibliothèque  « Titre du morceau »        [Rapide ▾] [Séparer]      │ barre
│ messages (séparation, brouillon, préparation) sur une ligne           │
├──────────────────────────────────────────────────────────────────────┤
│ ▶ ⏹ │ 🔁 A B 0:28.9→0:39.6 ✕ │ Vitesse Tonalité │ 0:12 / 2:26  Général │ transport
├───────────────┬──────────────────────────────────────────────────────┤
│ Voix  M S FX ◯◯│ forme d'onde + boucle + tête de lecture               │ pistes
│ …             │ (défilement interne)                                  │
├───────────────┴──────────────────────────────────────────────────────┤
│ Effets — Voix : [EQ] ▸ [Filtre] ▸ [Reverb] ▸ [+ Ajouter]              │ rack
└──────────────────────────────────────────────────────────────────────┘
```

### Choix techniques

- **Grille CSS** de cinq lignes ; seule la liste des pistes prend la hauteur restante et
  défile à l'intérieur. La hauteur du studio est calculée à l'affichage et au
  redimensionnement (fenêtre moins la position du studio et la marge basse de `<main>`).
- Le studio est plus large que le reste du site (jusqu'à 1500 px, centré), parce que
  les formes d'onde ont besoin de place.
- **Rack d'effets horizontal** : les effets sont côte à côte dans l'ordre du signal,
  comme des pédales, avec « + Ajouter » en bout de chaîne. Sans piste choisie, une
  ligne explique comment l'ouvrir.
- **Écran peu haut** (≤ 860 px, portable 13 pouces) : formes d'onde de 48 px, descriptions
  des effets en info-bulle, légendes des boutons de piste masquées (la valeur reste
  dans l'info-bulle et pour les lecteurs d'écran, via `--knob-caption`).
- **Petit écran** (< 900 px de large ou < 600 px de haut) : les zones s'empilent et la
  page défile normalement ; sur téléphone, le rack d'effets passe en colonne.
- **Titre du morceau** : l'API n'a pas de route pour lire une seule piste, donc la
  bibliothèque le transmet dans l'état de navigation (`[state]` sur le lien). Le
  navigateur garde cet état au rechargement (`history.state`). La piste originale
  porte ce titre, et les stems deviennent « Titre — Voix ».
- **Noms courts** dans la console : « Original », « Voix », « Batterie »… Le nom complet
  reste dans l'info-bulle et dans les noms accessibles des boutons.

### Vérifications

- `npm test` : 219 tests passent (+5 : titre transmis ou générique, noms courts, ligne
  d'aide des effets, lien de la bibliothèque qui transmet le titre). `npm run build` passe.
- Navigateur :
  - 1440 × 900 : aucune barre de défilement de page, rack ouvert avec EQ, Filtre et
    Reverb côte à côte, pistes qui défilent à l'intérieur ;
  - 1280 × 720 : aucune barre de défilement, environ 4 pistes visibles avec le rack ouvert ;
  - 375 × 812 (téléphone) : zones empilées, pas de défilement horizontal ;
  - le titre « iphone coupi.mp3 » est conservé au rechargement de la page.

### Place libre pour la suite

La zone « Entrée live » (B4, B5) du schéma pourra prendre place à gauche du rack
d'effets, sur la même ligne.

## Audit de l'interface du studio

### Démarche

Une trentaine de scénarios joués dans le navigateur, sur chaque zone : barre du haut,
transport, pistes, rack d'effets. Chaque scénario contient des cas normaux, des cas
limites et des combinaisons. Après chaque action, on relit l'état réel du store et
des nœuds Web Audio.

### Ce qui fonctionnait déjà

- Quitter le studio pendant la lecture coupe le son et nettoie les sources et les canaux.
- Lancer la lecture depuis la toute fin repart du début. Placer B avant A inverse les bords.
- Espace est ignoré dans le sélecteur de séparation.
- Deux solos à la fois : les deux pistes sont audibles. Mute et solo sur la même piste :
  le solo l'emporte.
- FX : changer de piste change le rack, et les réglages de chaque piste sont conservés.

### Quatre défauts corrigés (branche `fix/studio-audit`)

| Défaut | Correction |
|---|---|
| Après « Supprimer le brouillon », l'original restait coupé alors qu'il était la seule piste : plus aucun son | le moteur retient les originaux qu'il a coupés lui-même et les réactive quand les stems disparaissent ; un original coupé à la main reste coupé |
| Deux effets du même type avaient des noms accessibles identiques (deux « Retirer Reverb ») | numérotation dans les noms accessibles : « Reverb 1 », « Reverb 2 » |
| Placer A et B au même endroit était ignoré sans explication | le store renvoie si la boucle a été acceptée ; sinon, un message l'explique (« Boucle trop courte… ») |
| « Supprimer le brouillon » effaçait sans confirmation un calcul de plusieurs minutes | même dialogue de confirmation que pour supprimer une piste de la bibliothèque |

Tests : +7 (225 au total). `npm run build` passe. Navigateur : message de boucle
affiché ; noms « Retirer Reverb 1 » et « Retirer Reverb 2 » ; dialogue de
confirmation ouvert puis annulé, brouillon conservé ; après retrait des stems,
l'original est réactivé et audible.

### Améliorations et manques relevés (non traités)

- Stop pendant une boucle revient à 0:00, et non à A.
- Relancer la séparation quand les stems existent ne prévient pas que ce sera long.
- Les valeurs de l'EQ ne sont visibles qu'au survol ; retirer un effet ne peut pas être annulé.
- Manques : retirer une piste du studio ; réinitialiser le mixage et couper tous les
  solos ; mémoriser les réglages en quittant le studio ; télécharger un stem ou le
  mix ; raccourcis clavier ; déplacer les bords A et B à la souris ; zoom sur la forme
  d'onde ; copier une chaîne d'effets.

## Mission B3 — Vu-mètres et spectre de fréquences

### Objectif

Voir ce qu'on entend : le niveau gauche et droite du mix, avec un témoin de
saturation, et la répartition du son entre graves et aigus, en temps réel.

### Fonctionnalités réalisées

- **Vu-mètre stéréo** dans la barre de transport, entre le temps et le volume général :
  - une barre par canal (L en haut, R en bas), qui suit le niveau RMS en dBFS
    (−60 à 0 dB), verte, puis orange à partir de −12 dB, puis rouge à partir de −3 dB ;
  - un trait de crête, qui reste 1 s au plus fort récent puis redescend à 20 dB/s ;
  - un témoin de saturation par canal, rouge pendant 1,5 s quand un échantillon
    atteint 0 dBFS ;
  - la barre monte tout de suite mais redescend à 30 dB/s, pour ne pas trembloter.
- **Analyseur de spectre** à côté : 40 barres de 30 Hz à 16 kHz sur une échelle
  logarithmique (graves à gauche), avec les repères 100, 1k et 10k.
- Les deux montrent le **mix final**, après mute, solo, volumes, balance, effets et
  volume général. Ils fonctionnent aussi à une autre vitesse ou tonalité (A5).

### Choix techniques

- **Graphe d'écoute** (`shared/audio/stereo-analyser.ts`) : une prise sur le bus
  master, sans rien intercaler dans le chemin du son :

  ```text
  master ─┬─→ haut-parleurs (inchangé)
          └─→ GainNode (2 canaux) ─┬─→ ChannelSplitter ─┬─ 0 → AnalyserNode gauche
                                   │                    └─ 1 → AnalyserNode droite
                                   └─→ AnalyserNode spectre
  ```

  Un `AnalyserNode` laisse passer le son sans le modifier et garde la dernière fenêtre
  d'échantillons ; il n'a pas besoin d'être relié aux haut-parleurs. Le `GainNode`
  d'entrée force deux canaux (`channelCountMode: 'explicit'`, `speakers`) : une source
  mono, comme le micro de B4, s'affichera des deux côtés au lieu de laisser R vide.
- **Vu-mètres** : `getFloatTimeDomainData` sur 2048 échantillons (≈ 46 ms), sans
  lissage, puis RMS et crête convertis en dBFS (`20 × log10`). Les échantillons
  flottants peuvent dépasser 1 : la saturation reste donc visible quand le volume
  général dépasse 100 %.
- **Spectre** : `getByteFrequencyData` sur une FFT de 4096 points (≈ 10,8 Hz par bin),
  lissée à 0,75, plage −90 à −10 dB. Les 2048 bins sont regroupés en bandes
  logarithmiques ; chaque bande garde son bin le plus fort. Dans les graves, une bande
  plus étroite qu'un bin reprend le bin qui contient sa fréquence, pour ne pas laisser de trou.
- **Seuil de saturation à 0 dBFS**, et non −0,1 : sur un morceau du commerce
  masterisé très près de 0, le témoin restait allumé presque en permanence.
- **Séparation des rôles**, comme le demande le plan :
  - `PlaybackEngineService` expose seulement son bus master (`output`, un Signal en
    lecture seule, nul avant la première lecture) ; il ne connaît pas la visualisation ;
  - `OutputAnalysisService` branche un `StereoAnalyser` sur ce bus au premier
    affichage, et le remplace si le moteur crée un nouveau bus ;
  - les composants `app-vu-meter` et `app-spectrum` lisent une source
    (`LevelSource`, `SpectrumSource`) à chaque image et dessinent sur un `<canvas>`.
    Ils n'appellent jamais la Web Audio API : B4 pourra leur passer l'analyseur de
    l'entrée live.
- **Animation** : `requestAnimationFrame` (`shared/utils/animation-loop.ts`), démarrée
  après le premier rendu et arrêtée dans `DestroyRef.onDestroy`. Le navigateur la
  suspend quand l'onglet est caché. Le canvas n'est redimensionné que si sa taille
  affichée change, en tenant compte de la densité de l'écran.
- **Accessibilité** : vu-mètre et spectre ont `role="img"` et un nom accessible qui
  explique la lecture ; leur contenu n'est pas annoncé en continu, ce qui saturerait
  un lecteur d'écran.

### Tests et vérifications

- Nouveaux tests (+43) :
  - `audio-levels.spec.ts` (13) : conversion en dBFS, RMS et crête (sinusoïde pleine
    échelle : crête 0 dB, RMS −3 dB), place sur le vu-mètre, seuil de saturation,
    inertie de la barre, pause et chute du trait de crête ;
  - `spectrum-bands.spec.ts` (7) : un son de 1 kHz allume une seule bande, la bonne ;
    graves à gauche, aigus à droite ; aucune bande grave vide ; Nyquist ; cas limites ;
  - `stereo-analyser.spec.ts` (7) : branchement gauche → sortie 0, droite → sortie 1,
    mix → spectre ; entrée forcée en stéréo ; réglages des analyseurs ; la source n'est
    pas interceptée ; changement de source et nettoyage ; lecture des niveaux et du spectre ;
  - `output-analysis.service.spec.ts` (4) : repos sans bus master, branchement dès
    qu'il existe, un seul analyseur par bus, changement de bus ;
  - `vu-meter.spec.ts` (6) et `spectrum.spec.ts` (5) : nom accessible, boucle
    d'animation arrêtée à la destruction, montée et retombée de la barre, trait de
    crête, témoin allumé puis éteint, barres proportionnelles, repères ;
  - `playback-engine.service.spec.ts` (+1) : bus master exposé après la première lecture.
- `npm test` : 268 tests passent dans 30 fichiers. `npm run build` passe.
- Navigateur, sur « Take It To The Limit » :
  - lecture : spectre et vu-mètres animés, aucune erreur dans la console ; niveaux lus
    entre −15 et −11 dB RMS, crêtes vers −1 à −6 dB ;
  - témoin de saturation allumé à gauche vers 0:02 : le fichier MP3 lui-même contient
    176 échantillons à pleine échelle à gauche (le premier à 1,53 s) et 205 à droite ;
  - mute de la piste : les deux vu-mètres retombent à −60 dB et le spectre à 0 ; retour
    du son au démute ;
  - 1440 × 900 : tout le transport tient sur une ligne ; 375 × 812 : le spectre et les
    vu-mètres passent sous le temps, sans défilement horizontal.

### Limites

- Vu-mètres et spectre montrent le mix, pas une piste à la fois.
- Le RMS sur 46 ms n'est pas un vrai vu-mètre normalisé (VU ou LUFS) : il sert à voir
  le niveau, pas à mesurer une sonie.
- Le témoin de saturation ne voit que les échantillons : un dépassement entre deux
  échantillons (*true peak*) n'est pas détecté.
- Le fond animé du plan (spectre ou WebGL derrière le studio) n'est pas fait : il reste
  le bonus butterchurn.

## Mission B4 — Entrée live

### Objectif

Jouer par-dessus le morceau : brancher une guitare (sur une carte son) ou un micro,
le traiter par une chaîne d'effets d'entrée et l'écouter en direct, synchronisé avec
la lecture.

### Fonctionnalités réalisées

- Zone **« Entrée live »** en bas à gauche du studio (la place prévue dans « Place
  libre pour la suite »), à côté du rack d'effets :
  - bouton **Activer l'entrée**, qui déclenche la demande d'autorisation du navigateur ;
  - **choix de l'entrée** (carte son, micro USB, micro intégré) ; changer d'entrée
    rouvre le flux sur la nouvelle ; la liste se met à jour quand on branche ou
    débranche une carte son ;
  - **vu-mètre d'entrée** (le composant de B3) et bouton **Gain** pour régler le niveau ;
  - **Écoute** en direct, coupée par défaut, avec son volume ; un message conseille
    le casque dès qu'elle est active ;
  - **FX** : ouvre la chaîne d'entrée dans le rack d'effets existant ; la ligne
    « Effets actifs » résume ce qui est allumé (« EQ graphique ▸ Distorsion ») ;
  - **Couper** libère le micro (le voyant du navigateur s'éteint), comme le fait aussi
    le retour à la bibliothèque ;
  - latence de sortie annoncée par le navigateur (≈ 50 ms mesurés ici).
- **Messages d'erreur clairs** : autorisation refusée (avec la marche à suivre), aucune
  entrée, entrée occupée par une autre application, entrée disparue, page non
  sécurisée, et entrée débranchée pendant l'utilisation.
- **Deux nouveaux effets**, **Distorsion** (saturation, tonalité, niveau) et **Delay**
  (temps, répétitions, mélange). Ils sont aussi proposés dans le rack des pistes, comme
  le suggère le sujet.

### Choix techniques

- **Graphe d'entrée**, conforme au cahier des charges, l'EQ en tête :

  ```text
  getUserMedia → MediaStreamSource → Gain d'entrée (mono) ─┬─→ début de chaîne → EQ → Distorsion → Delay → sortie ─→ Écoute → master
                                                           └─→ vu-mètre d'entrée                                └─→ (B5 : MediaRecorder)
  ```

- **Capture sans traitement de la voix** : `echoCancellation`, `noiseSuppression` et
  `autoGainControl` à `false`. Pensés pour les appels, ils écrasent le son d'un
  instrument. Contrepartie : sans casque, le haut-parleur repart dans le micro, d'où
  l'écoute coupée par défaut.
- **Entrée ramenée en mono** (`channelCount: 1`, `explicit`, `speakers`) : une guitare
  branchée sur l'entrée 1 d'une interface stéréo ne s'entendrait sinon qu'à gauche.
- **Chaîne d'entrée rangée dans `StudioStore`** sous l'identifiant `LIVE_INPUT_ID`,
  comme celle d'une piste. Le rack d'effets (A3) la modifie donc sans aucun
  changement, et elle bénéficie des mêmes règles (EQ toujours premier). Sa chaîne de
  départ est EQ actif, puis distorsion et delay prêts mais contournés : un micro n'a
  pas besoin de distorsion.
- **Branchement de la chaîne** : `syncEffectRack` (`shared/audio/effect-rack.ts`) suit
  la même règle que le canal d'une piste dans le moteur : crée les effets ajoutés,
  libère les effets retirés, et ne rebranche que si la liste ou l'ordre change. Le moteur
  de Louis n'a pas été modifié pour cela ; les deux codes pourraient être fusionnés plus tard.
- **Piège trouvé pendant la vérification** : rebrancher la chaîne débranche toutes les
  sorties de son nœud d'entrée, ce qui coupait aussi le vu-mètre d'entrée (il restait
  à −60 dB alors que le son passait). La chaîne a maintenant son propre nœud de départ.
- **Écoute vers le bus master** : `PlaybackEngineService.masterBus()` (ajouté) crée le
  bus s'il n'existe pas encore. L'entrée passe ainsi par le volume général, apparaît
  sur les vu-mètres de sortie (B3), et utilise le même `AudioContext` que la lecture :
  elle est synchronisée avec le morceau. Si le moteur recrée son bus, l'écoute le suit.
- **Sortie de chaîne exposée** (`LiveInputService.output`, Signal) : l'enregistrement
  (B5) s'y branchera pour enregistrer le son avec les effets.
- **Distorsion** : `WaveShaperNode` avec la courbe `tanh(k·x) / tanh(k)`, `k` de 1 à 50
  selon la saturation, suréchantillonnée 4× contre le repliement des aigus ; passe-bas
  « tonalité » ; gain de sortie pour compenser le volume. La courbe n'est recalculée que
  si la saturation change.
- **Delay** : `DelayNode` (2 s maximum) avec une boucle de réinjection (permise parce
  qu'elle contient un `DelayNode`), plafonnée à 90 % pour que les répétitions s'éteignent ;
  mélange à puissance constante, comme la reverb.
- **Ouvertures concurrentes** : un compteur invalide une ouverture encore en attente
  d'autorisation si l'on coupe ou change d'entrée entre-temps ; le flux arrivé en retard
  est aussitôt libéré.

### Correction de mise en page

Le studio était une grille à cinq lignes dont la quatrième s'étirait. Comme la ligne
des messages n'existe pas toujours, c'est la ligne du bas (aide des effets) qui
s'étirait, pas la liste des pistes. Avec l'entrée live en bas, il restait un grand vide.
Le studio est maintenant une colonne flexible où seule la liste des pistes s'étire.

### Tests et vérifications

- Nouveaux tests (+51) :
  - `distortion-delay.spec.ts` (10) : courbe symétrique, croissante, plus saturée quand
    on monte, bornée ; branchement et réglages de la distorsion, courbe recalculée
    seulement si besoin ; boucle de réinjection du delay et bornes ; catalogue ;
  - `effect-rack.spec.ts` (5) : ordre de la chaîne, chaîne vide, réglage sans rebranchement,
    retrait, changement d'ordre ;
  - `media-error.spec.ts` (5) : un message par cas d'erreur, sans détail technique ;
  - `live-input.service.spec.ts` (17) : contraintes de capture, reprise du contexte,
    graphe complet, chaîne du store appliquée et suivie en direct, écoute coupée par
    défaut puis réglée, gain borné, liste des entrées, niveaux, refus d'autorisation,
    page non sécurisée, coupure, coupure pendant l'autorisation, changement d'entrée,
    entrée débranchée, nouveau bus master ;
  - `live-input-panel.spec.ts` (9) : états coupé, en attente, en erreur et actif,
    changement d'entrée, vu-mètre, écoute et conseil du casque, FX et résumé, latence ;
  - `effect-chain.spec.ts` (+1), `playback-engine.service.spec.ts` (+1),
    `studio-page.spec.ts` (+3) : chaîne de départ de l'entrée, `masterBus()`, zone en bas
    du studio, rack de l'entrée, entrée coupée en quittant le studio.
- Le test Spleeter « plusieurs blocs » (B1) dépassait le délai de 5 s de Vitest (5,06 s
  seul, 5,4 s avec le serveur de développement lancé) : délai explicite de 30 s. Ce test
  n'utilise rien de ce qui a changé ici.
- `npm test` : 322 tests passent dans 35 fichiers (319, puis +3 avec la correction
  ci-dessous). `npm run build` passe.
- **Essai du binôme dans Chrome avec un vrai micro : l'entrée fonctionne.** Un défaut
  relevé : après un changement d'entrée, la liste restait affichée sur « Par défaut ».
  - Cause : la sélection était posée par `[value]` sur le `<select>`. La liste des
    entrées n'arrive qu'après l'ouverture du flux (les noms ne sont donnés qu'après
    l'autorisation), et un `[value]` appliqué avant les options n'est pas réappliqué.
    De plus, le bloc des réglages disparaissait le temps de rouvrir le flux, puis était
    recréé.
  - Correction : `[selected]` sur chaque option, et un état `switching` qui garde les
    réglages affichés (liste grisée) pendant le changement.
  - Vérifié : à l'ouverture sur l'entrée par défaut, la liste montre l'entrée réelle
    (« Interface USB ») ; pendant un changement, la liste reste en place, grisée ; après,
    elle montre la nouvelle entrée. Tests : +2 pour la zone, +1 pour le service.
- Navigateur (le panneau navigateur de l'application bloque le micro) :
  - **refus réel** : `NotAllowedError` reçu, message affiché en rouge sous le bouton ;
  - **entrée simulée** (`getUserMedia` remplacé, pour ce test seulement, par une
    sinusoïde de 220 Hz d'amplitude 0,3) : état actif, deux entrées listées, vu-mètre
    d'entrée à −10,5 dB de crête et −13,4 dB RMS (valeurs attendues pour 0,3) ;
    vu-mètres de sortie à −60 dB écoute coupée, −13,5 dB écoute active ; distorsion
    activée depuis le rack : 3 bandes du spectre allumées avant, 11 après (les
    harmoniques) ; « Couper » : flux arrêté (`ended`), sortie nulle, bouton d'activation revenu ;
  - 1440 × 900 : zone d'entrée en bas à gauche, rack à droite, pistes étirées ;
    375 × 812 : zones empilées, sans défilement horizontal.

### Limites

- Essayé par le binôme dans Chrome avec un vrai micro, puis avec une guitare sur une
  carte son, y compris le débranchement de la carte son pendant l'utilisation : tout
  fonctionne.
- La latence d'entrée (carte son → navigateur) n'est pas mesurable par la Web Audio API :
  seule la latence de sortie est affichée. Le monitoring logiciel ajoute toujours un
  petit retard ; une carte son avec écoute directe matérielle fait mieux.
- L'entrée est traitée en mono : pas d'entrée stéréo (clavier, deux micros).
- La chaîne d'entrée est remise à zéro en quittant le studio, comme celles des pistes.

## Mission B5 — Enregistrement des prises

### Objectif

S'enregistrer en jouant par-dessus le morceau, retrouver la prise comme une piste du
studio, calée sur le morceau, puis la garder dans la bibliothèque.

### Fonctionnalités réalisées

- Dans la zone « Entrée live », une fois l'entrée active :
  - bouton **● REC** : lance la lecture si elle est arrêtée, puis enregistre ; il devient
    **■ Arrêter**, avec la durée de la prise ;
  - choix **Avec effets** (le son entendu, effets d'entrée « imprimés ») ou **Son brut**
    (l'instrument après le gain, sans les effets d'entrée), comme le prévoit le cahier
    des charges ;
  - **Pause** ou **Stop** du transport terminent aussi la prise ; couper l'entrée aussi,
    en gardant ce qui a été enregistré.
- La prise devient une **piste « Prise n »** du studio : forme d'onde, mute, solo,
  volume, balance et effets comme les autres pistes. Elle est **calée sur le morceau** :
  elle commence là où l'enregistrement a commencé.
- Liste **Prises** : durée et source de chaque prise, bouton **⤓ Bibliothèque** (envoi
  avec progression, puis « ✓ Dans la bibliothèque ») et **✕** pour retirer la prise.
- Un avertissement prévient quand la prise ne pourra pas être calée : vitesse
  différente de 100 %, ou boucle active.

### Choix techniques

- **Graphe** : la sortie choisie de l'entrée live est branchée, en plus de l'écoute,
  sur un `MediaStreamAudioDestinationNode`, dont le flux est enregistré par
  `MediaRecorder`.

  ```text
  Entrée live ─┬─ avec effets (fin de chaîne, LiveInputService.output) ─┐
               └─ son brut (après le gain, LiveInputService.dryOutput) ─┴─→ MediaStreamDestination → MediaRecorder
  ```

- **Format** : le premier que le navigateur sait enregistrer parmi WebM/Opus (Chrome),
  Ogg/Opus (Firefox) et MP4 (Safari), à 160 kbit/s : environ 1,2 Mo par minute, contre
  10 Mo pour un WAV stéréo. La limite de 25 Mo du backend laisse donc une vingtaine de
  minutes. `MediaRecorder` remet le fichier par morceaux de 250 ms.
- **Calage sur le morceau** : toutes les pistes du studio commencent à 0. La prise est
  donc décodée (`decodeAudioData`), puis précédée d'autant de silence que la position
  de départ (`placeTake`).
  - La position de départ est lue sur l'horloge audio au moment du départ
    (`PlaybackEngineService.positionNow()`, ajouté) : `position()` n'est mise à jour
    que toutes les 50 ms, ce qui décalerait la prise d'autant.
  - **Compensation de latence** : on entend le morceau en retard (latence de sortie),
    donc on joue en retard. La prise est avancée de la latence annoncée par le
    navigateur (`baseLatency + outputLatency`, 50 ms ici). Si cette avance dépasse la
    position de départ, le début de la prise est coupé.
- **Envoi à la bibliothèque** : l'upload existant (`TrackService.upload`, avec sa
  progression) reçoit la prise compressée telle que `MediaRecorder` l'a produite.
  - Type simplifié (`audio/webm` au lieu de `audio/webm;codecs=opus`) : c'est le type
    que le backend compare à sa liste et enregistre.
  - Titre lisible (« Morceau — Prise 1 », sans l'extension du morceau d'origine).
  - **Nom de fichier en ASCII** : premier essai, le nom « … — Prise 1.webm » est arrivé
    en « â Prise 1.webm » dans la bibliothèque. Multer lit les noms de fichier d'un envoi
    multipart en Latin-1 ; le titre, envoyé comme champ, n'a pas ce problème.
  - Une prise déjà envoyée n'est pas renvoyée (pas de doublon) ; après un échec, on
    peut réessayer.
- **Backend** : `audio/webm` était déjà accepté (ajouté avec GridFS) et
  `API_CONTRACT.md` cite déjà le WebM. Il manquait le test prévu par le plan :
  `backend/test/upload-webm.test.js`, sans MongoDB (GridFS et `Track.create`
  simulés). Le test a montré que Multer ramène lui-même `audio/webm;codecs=opus` à
  `audio/webm`. Le contrat HTTP ne change pas.
- **Nettoyage** : la destination d'enregistrement est débranchée et son flux arrêté à
  la fin de chaque prise. Quitter le studio jette la prise en cours (elle n'est pas
  décodée) et oublie les prises non envoyées.

### Tests et vérifications

- Frontend, nouveaux tests (+34) :
  - `take-audio.spec.ts` (8) : choix du format, type simplifié et extension, titre sans
    extension, nom ASCII, calage avec silence, latence plus grande que le départ, tampon
    jamais vide, latence additionnée ;
  - `recording.service.spec.ts` (17) : sans entrée, sans `MediaRecorder`, branchement
    avec effets et son brut, lecture lancée ou non, prise calée (9,95 s de silence pour
    un départ à 10 s et 50 ms de latence), destination libérée, numérotation, arrêt par
    le transport ou par la coupure de l'entrée, prise vide, sortie du studio, retrait,
    envoi (type, nom, titre, progression, pas de doublon), échec puis nouvel essai,
    limite de 25 Mo ;
  - `live-input-panel.spec.ts` (+6), `playback-engine.service.spec.ts` (+1,
    `positionNow`), `live-input.service.spec.ts` (+1, `dryOutput`), `studio-page.spec.ts`
    (+1 et un test complété).
- Backend : `upload-webm.test.js` (3) : WebM accepté et stocké avec son type, fichier
  texte refusé, type avec `codecs` ramené à `audio/webm`.
- `npm test` : 356 tests frontend dans 37 fichiers ; 14 tests backend. `npm run build` passe.
- Navigateur, avec l'entrée simulée (sinusoïde de 330 Hz, le panneau navigateur de
  l'outil bloquant le micro) :
  - prise de 3 s lancée à 10 s : « Prise 1 », 3,06 s, calée à 9,95 s ; premier son
    de la piste à 9,957 s ; WebM/Opus, 62 Ko ;
  - envoi à la bibliothèque : `[multer] Type accepté : audio/webm`, `201` ; la prise
    apparaît dans « Mes pistes » et se lit (3,0 s, sans erreur) ; le nom de fichier mal
    encodé a conduit à la correction ASCII ci-dessus. La piste d'essai a ensuite été
    supprimée de la bibliothèque ;
  - 1440 × 900 : la zone d'entrée avec une prise tient sans défilement de la page.

### Limites

- Essayé par le binôme dans Chrome, au casque, avec un vrai micro puis une guitare : la
  prise tombe en place sur le morceau et s'envoie à la bibliothèque. Le calage dépend
  toutefois de la latence réelle de la carte son (voir ci-dessous).
- La latence d'entrée n'est connue que si le navigateur l'annonce (Chrome le fait) ; ce
  qui reste (pilote de la carte son, etc.) se règle à la main, prise par prise (voir les
  correctifs ci-dessous).
- Prise enregistrée à travers une boucle : elle continue pendant que le morceau revient
  en arrière, donc seul le premier passage tombe en place (un avertissement le dit).
- Une prise enregistrée à 80 % reste calée tant que le morceau est joué à 80 % ; à une
  autre vitesse, elle se décale progressivement (elle garde sa vitesse d'origine).
- L'arrivée d'une prise, ou son décalage, pendant la lecture relance toutes les pistes à
  la même position : on peut entendre une courte reprise.
- Les prises non envoyées sont perdues en quittant le studio.

### Correctifs (demandes de Rémi après essai)

Deux problèmes relevés en s'enregistrant pour de vrai :

1. **La prise arrivait un peu en retard** sur le morceau.
2. **Une prise faite avec la vitesse ou la tonalité modifiées les subissait aussi** : à
   la relecture, la guitare était ralentie ou transposée comme le morceau.

Les deux venaient de la même façon de faire : la prise était collée dans une piste
précédée de silence, puis jouée comme les autres pistes, donc par Signalsmith (A5) quand
la vitesse ou la tonalité changeaient. Une prise est maintenant une **piste « libre »** :

- `StudioTrack` gagne `startAt` (position du morceau où commence le son de la prise) et
  `recordedRate` (vitesse du morceau pendant la prise). Le son reste tel qu'enregistré,
  sans silence ajouté.
- Le moteur (`PlaybackEngineService`) joue les prises par une `AudioBufferSourceNode` à
  part, **sans Signalsmith** : ni la vitesse ni la tonalité du morceau ne s'y appliquent.
  La source démarre quand le morceau atteint `startAt`, à n'importe quelle vitesse
  (`takeSchedule` dans `shared/utils/track-timing.ts`). En boucle, la prise ne peut pas
  boucler seule : chaque tour est programmé à l'avance (1,2 s), sur l'horloge audio, à
  l'instant où la lecture revient à A, et s'arrête à B. Un changement de vitesse ou de
  boucle pendant la lecture relance les sources à la même position.
- **Latence d'entrée** : Chrome annonce la latence de la piste du micro
  (`getSettings().latency`). Elle s'ajoute maintenant à la latence de sortie, et le
  panneau affiche les deux. À une autre vitesse, le retard est converti en temps du
  morceau (`latence × vitesse`).
- **Décalage manuel** : chaque prise a des boutons ◀ / ▶ (10 ms plus tôt ou plus tard) et
  affiche son décalage (clic pour le remettre à 0), borné à ±1 s. Le dernier décalage
  réglé s'applique aux prises suivantes et est retenu d'une visite à l'autre : il
  dépend de la carte son, pas de la prise.
- La forme d'onde d'une prise est dessinée à sa position, sur la durée qu'elle occupe
  sur le morceau (une prise de 10 s enregistrée à 50 % couvre 5 s du morceau).
- L'avertissement sur la vitesse devient une information : la prise garde le son de
  l'instrument, sans la vitesse ni la tonalité, et reste calée tant que le morceau est
  joué à cette vitesse.

Tests (+20) :

- `track-timing` via le moteur, `playback-engine.service.spec.ts` (+9) : départ à la
  position, reprise au milieu, prise commencée avant le morceau, durée du studio, pas de
  Signalsmith pour une prise à 80 % et +2 demi-tons, reprise au milieu d'une prise
  enregistrée à 80 %, tours de boucle programmés à l'avance, relance au changement de
  vitesse, arrêt avec la pause ;
- `take-audio.spec.ts` : position avec latence, conversion à une autre vitesse, départ
  avant le morceau, conversion du décalage, latence d'entrée ;
- `recording.service.spec.ts` (+5) : position et vitesse retenues, latence d'entrée,
  décalage manuel et report sur la prise suivante, remise à 0, borne ;
- `live-input-panel.spec.ts` (+3), `live-input.service.spec.ts` (latence d'entrée),
  `studio-page.spec.ts` (+1, forme d'onde placée).
- `npm test` : 425 tests frontend. `npm run build` passe. Au passage, un test lourd de
  B1 (Spleeter, un bloc) a reçu le même délai de 30 s que son voisin : avec les 43
  fichiers lancés en parallèle, il dépassait parfois les 5 s par défaut.

Navigateur, avec l'entrée simulée (son de 330 Hz) :

- prise enregistrée à 80 % : « à 80 % » dans la liste. Elle est placée à −0,042 s, soit
  52 ms de latence (sortie 42 ms et entrée 10 ms, annoncée par Chrome) convertis à 80 %.
- trois clics sur ▶ : décalage de +30 ms appliqué pendant la lecture, et annoncé pour les
  prochaines prises.
- morceau à 80 % et **+12 demi-tons**, original coupé : la fréquence dominante en sortie
  est de 328 Hz, celle de la prise (transposée, elle serait à 660 Hz).
- Le studio a ensuite été remis dans son état d'origine : prise retirée, vitesse,
  tonalité et décalage remis à zéro.

## Bonus — Fond animé WebGL (butterchurn)

### Objectif

Ajouter au studio un visuel qui réagit à la musique, avec `butterchurn` : une
réécriture en WebGL du visualiseur MilkDrop, qui joue des presets (équations et
shaders) à partir du son.

### Fonctionnalités réalisées

- Bouton **✦ Visuel** dans le transport : il affiche ou cache une scène animée au-dessus
  des pistes. Le choix est retenu d'une visite à l'autre (`localStorage`).
- Le visuel écoute le **bus master**, comme les vu-mètres de B3. Il réagit donc au mix
  final, après volumes, mute, solo et effets, entrée live comprise quand son écoute
  est ouverte.
- Sur la scène : nom du preset, **‹ ›** pour changer de visuel (fondu de 2,5 s),
  **Auto** pour en changer toutes les 25 s pendant la lecture, **⛶** pour le plein écran.
- Messages clairs si le navigateur ne sait pas faire de WebGL 2, ou si le chargement échoue.

### Choix techniques

- `MusicVisualizerService` possède le visualiseur et sa boucle d'animation. Le composant
  `app-visualizer` ne fait que lui prêter son canvas (`attach`) et le reprendre
  (`detach`) : il ne touche ni au graphe audio ni à WebGL.
- **Chargement à la demande** : butterchurn et le pack de presets « minimal » (29 presets)
  ne sont téléchargés qu'au premier affichage du visuel, environ 67 Ko transférés en
  tout. Ils passent par un `InjectionToken` (`VISUALIZER_LOADER`), comme Signalsmith en
  A5, et les tests fournissent un faux.
- **Performance** : le rendu suit la taille affichée du canvas, mais il est plafonné à
  1 280 pixels de large. À la reprise du canvas, la boucle s'arrête, le son est
  débranché et le contexte WebGL est libéré, car le navigateur en limite le nombre.
- Le visualiseur se branche sur une branche du bus master qui ne va pas aux
  haut-parleurs : il n'ajoute rien au son.
- Le changement automatique est coupé par défaut si le système demande de limiter les
  animations (`prefers-reduced-motion`).
- Les deux bibliothèques sont des modules UMD (CommonJS). Elles sont déclarées dans
  `allowedCommonJsDependencies`, et `unwrapModule` retrouve l'objet utile quel que soit
  l'emballage du module.

### Tests et vérifications

- Nouveaux tests (+20) :
  - `music-visualizer.service.spec.ts` (11) :
    - coupé par défaut, choix retenu ;
    - bibliothèque chargée une seule fois, taille du canvas, premier preset sans fondu ;
    - dessin à chaque image et suivi de la taille ;
    - bus master suivi quand il apparaît ou change ;
    - presets en boucle avec fondu, changement automatique pendant la lecture seulement ;
    - arrêt propre ;
    - chargement arrivé en retard ignoré ;
    - sans WebGL 2 et en cas d'échec, un message ;
  - `visualizer.spec.ts` (5) : emballages UMD, taille du rendu ;
  - `visualizer.spec.ts` du composant (3) et `studio-page.spec.ts` (+1, bouton Visuel).
- `npm test` : 376 tests frontend dans 40 fichiers. `npm run build` passe, sans avertissement.
- Navigateur : le visuel démarre, réagit à la lecture et change de preset, sans erreur
  dans la console.

### Limites

- Le visuel demande du WebGL 2 et une carte graphique correcte. Sur une machine faible,
  il vaut mieux le couper pendant un enregistrement.
- Les presets sont ceux du pack « minimal » de `butterchurn-presets` (licence MIT). Les
  packs complets pèsent plusieurs mégaoctets.

## Refonte de l'interface — un vrai studio

### Objectif

Donner à l'application l'allure et l'ergonomie d'une station audio (DAW), au lieu
d'un site web aux cartes blanches : interface sombre, studio en plein écran, pistes
colorées, règle de temps, transport compact, barre d'état.

### Ce qui change pour l'utilisateur

- **Thème sombre** sur tout le site. Les formes d'onde, les vu-mètres et le visuel
  ressortent mieux, et l'œil fatigue moins pendant une longue session. Toutes les
  couleurs sont des variables CSS (`styles.css`), et les composants n'en codent plus en dur.
- **Barre de l'application** fine et collée en haut, au nom de **WebJam Studio** (le
  nom du projet ; l'ancien nom venait du starter). Le lien de la page en cours est
  surligné. Sur téléphone, seul le logo reste.
- **Studio en plein écran**, sur toute la largeur et toute la hauteur de la fenêtre :
  - barre du morceau : retour, titre, séparation IA ;
  - **transport** sur une ligne : ⏹ ▶, **afficheur LCD** du temps, boucle A–B,
    vitesse et tonalité, spectre et vu-mètres, volume général, ✦ Visuel ;
  - **pistes** : une **règle de temps** cliquable au-dessus (graduations, boucle, tête
    de lecture), et un en-tête par piste avec une **couleur par rôle** (original en
    bleu, voix en rose, batterie en jaune, basse en violet, autres en cyan, prises en
    rouge). La forme d'onde reprend la couleur de sa piste ;
  - **fond animé** (bonus) derrière tout le studio : visible autour des panneaux et,
    atténué, à travers eux ; ses commandes sont dans la barre d'état ;
  - **dock** : entrée live et rack d'effets. Les effets sont des modules de rack, avec un
    voyant d'alimentation et un câble entre deux modules ;
  - **barre d'état** : progression de la séparation, brouillon, préparation et messages
    de boucle (avant, une ligne de messages apparaissait et disparaissait sous le titre,
    et faisait sauter la page), avec un rappel des raccourcis.
- **Boutons** : neutres par défaut, l'action principale en vert (Séparer, Activer
  l'entrée, Envoyer, Se connecter), mute en jaune, solo en bleu, REC en rouge (il pulse
  pendant la prise).
- **Bibliothèque et compte** dans le même thème : lignes de morceaux façon navigateur
  de fichiers, cartes de connexion et d'inscription étroites et centrées.

### Choix techniques

- **Rien n'a changé dans le fonctionnement** : services, store, graphe audio et contrat
  HTTP sont intacts. La refonte touche les templates, le CSS, et un composant nouveau,
  `app-timeline-ruler`. Les classes, les libellés et les `aria-label` utilisés par les
  tests et les lecteurs d'écran sont conservés.
- `main:has(.studio)` retire la largeur maximale des pages simples : le studio prend
  toute la fenêtre, sans toucher au routeur.
- La couleur d'une piste passe par une variable CSS (`--track-color`) posée sur sa
  ligne. La forme d'onde la lit déjà (elle dessine avec la couleur CSS de son canvas),
  donc sans modifier son code.
- Les canvas ne lisent pas les variables CSS : leurs couleurs sont dans
  `shared/utils/studio-theme.ts`, alignées sur le thème.
- Angular Material passe à son thème sombre prédéfini (`cyan-orange`) pour la fenêtre
  de confirmation et les notifications.
- Contrastes : les trois niveaux de texte font 15:1, 8:1 et 4,9:1 sur le fond des
  panneaux (AA). Le focus clavier est un anneau vert visible sur tous les contrôles.
- Écrans : le transport tient sur une ligne dès 1 280 px (mesures plus étroites en
  dessous de 1 366 px). La scène passe sous les pistes en dessous de 1 200 px, le
  dock s'empile en dessous de 900 px, et les pistes s'empilent sur téléphone.

### Tests et vérifications

- Nouveaux tests (+14) :
  - `timeline-ticks.spec.ts` (7) : choix du pas, graduations, positions, format du temps ;
  - `timeline-ruler.spec.ts` (5) : repères, tête de lecture, boucle, clic pour aller au
    temps, règle cachée aux lecteurs d'écran ;
  - `studio-page.spec.ts` (+2) : couleur de chaque piste, règle et barre d'état ;
  - le test du vu-mètre lit maintenant ses couleurs dans `studio-theme.ts`.
- `npm test` : 390 tests frontend dans 42 fichiers. `npm run build` passe.
- Navigateur :
  - en 1024 × 768, en 1440 × 900 et sur téléphone (375 px) : studio sans défilement de
    la page sur ordinateur, sans débordement horizontal sur téléphone ;
  - séparation en mode Rapide : progression dans la barre d'état, quatre stems
    colorés, l'original coupé ;
  - rack d'effets de la voix avec un filtre ajouté ;
  - bibliothèque et connexion.
- Un défaut trouvé au passage, et corrigé : sur téléphone, le nom de l'application
  chevauchait le menu.

### Fond animé derrière le studio (demande du binôme)

Dans un premier temps, le visuel du bonus était une scène à côté des pistes. À la
demande de Rémi, il est devenu le **fond de tout le studio** :

- `app-visualizer` est posé en `position: absolute` derrière les panneaux
  (`.backdrop`, `z-index: 0`), et les panneaux passent au-dessus (`z-index: 1`).
- Avec le visuel, les panneaux deviennent semi-transparents (76 % d'opacité, 84 % pour
  les en-têtes de pistes et la règle), et l'espace entre eux s'élargit pour laisser
  voir le visuel autour. Les formes d'onde gardent un fond sombre teinté de la couleur
  de la piste, pour rester lisibles.
- Pas de flou derrière les panneaux (`backdrop-filter`) : il serait recalculé à chaque
  image du visuel, sur toute la surface du studio.
- **Le visuel suit le son** (autre demande de Rémi) : sans son, il passe **au repos**.
  Un preset MilkDrop bouge aussi tout seul, au fil du temps ; le son ne fait que le
  moduler (pulsations sur les basses, scintillements sur les aigus). En pause, il
  continue donc de tourner, mais calme puisqu'il n'entend plus rien, et l'affichage
  l'atténue à 35 % (fondu de 1,2 s). Il reprend toute sa luminosité avec la lecture.
  « Du son passe » (`playing`) : le morceau joue, ou l'entrée live est ouverte avec son
  écoute. Le temps passé au repos ne compte pas pour le changement automatique (Auto).
- Une première version figeait le visuel sur sa dernière image en pause. Elle a été
  abandonnée : un visuel figé ne « réagit » plus au silence, alors qu'un visuel au repos
  montre bien qu'il n'y a plus de son.
- Tests (+3) : dessin continu au repos, détection du son (lecture, entrée écoutée),
  passage au repos de l'affichage, pause sans effet sur le délai d'Auto.
  `npm test` : 399 tests frontend.
- **Correction : le visuel repartait d'un coup après une vingtaine de secondes de
  pause** (signalé par Rémi). Butterchurn divise le niveau sonore du moment par une
  moyenne à long terme (`longAvg`). En silence, cette moyenne s'éteint ; sous 0,001,
  butterchurn considère qu'il n'a rien entendu et force les niveaux à 1 (« volume
  normal ») : le visuel se remettait à bouger comme en pleine musique.
  - `calmWhenSilent` (dans `shared/audio/visualizer.ts`) enveloppe le visualiseur. Au
    repos, il ne laisse plus butterchurn mettre ses niveaux à jour : ils restent à zéro,
    et la moyenne garde sa valeur d'avant la pause. La reprise se fait donc sans à-coup.
  - Tant que rien n'a encore été entendu, butterchurn garde son adaptation rapide de
    démarrage.
  - Si une version de butterchurn change ces champs internes, `audioLevelsOf` ne les
    trouve plus et le visuel fonctionne comme avant, sans la correction.
  - Tests (+6) : niveaux à zéro après un long silence, reprise sans à-coup, adaptation
    tant que rien n'a été entendu, transmission au visualiseur, lecture des niveaux
    internes, signal de repos à chaque image. `npm test` : 405 tests frontend.
  - Navigateur, luminosité moyenne du visuel relevée toutes les 2 s pendant 38 s de
    pause : elle diminue puis reste basse (entre 1 et 5 sur 255) au-delà de 20 s, sans
    remontée. Pendant la lecture, elle va de 45 à 143.
- Le visuel étant derrière les panneaux, ses commandes (preset, ‹ ›, Auto, plein écran)
  passent dans la **barre d'état**, avec un nouveau composant `app-visualizer-controls`.
  En plein écran, le même composant s'affiche par-dessus le visuel. Le plein écran est
  géré par le service (`toggleFullscreen`, `syncFullscreen`).
- Tests (+5) : `visualizer-controls.spec.ts` (3), `visualizer.spec.ts` (commandes
  seulement en plein écran, suivi du plein écran), `music-visualizer.service.spec.ts`
  (+1, plein écran), et `studio-page.spec.ts` (visuel en fond, commandes dans la barre
  d'état). `npm test` : 395 tests frontend dans 43 fichiers ; `npm run build` passe.
- Navigateur, en 1024 × 768 et 1440 × 900 pendant la lecture : visuel derrière tout le
  studio, panneaux et formes d'onde lisibles, console vide. Le navigateur intégré de
  l'outil refuse le plein écran (« Permissions check failed ») ; essayé ensuite par le
  binôme dans Chrome : il fonctionne.

### Limites

- Un seul thème (sombre). Un thème clair demanderait de dédoubler les variables et
  les couleurs des canvas.
- Observé pendant l'essai, sans lien avec la refonte (B2) : pour ce morceau de 5 min,
  le brouillon de stems ne peut pas être enregistré. Il fait 214 Mo, alors qu'IndexedDB
  accepte au plus 133 Mo par valeur dans ce navigateur. Les stems restent utilisables
  dans le studio, et le message s'affiche dans la barre d'état.
- Le studio a été refait sur l'interface de Louis (A1 à A5). Essais sur la machine de
  Louis et sur l'écran de démo : tout fonctionne. Il reste la relecture du code par
  Louis (PR #5).

## Correctif B1 — Séparation rapide sur un morceau masterisé fort

### Problème

En préparant la vidéo de démo avec « Saturday » de Josh Woodward (CC BY), la
séparation rapide échouait avec « La sortie Spleeter 3 contient des valeurs
invalides ». Les quatre modèles Spleeter sont en demi-précision (`*.fp16.onnx`) : sur
un morceau masterisé fort (volume moyen −14 dB, crêtes à 0 dB), les calculs internes
dépassent la limite de ce format (±65 504) et la sortie contient des infinis. Le même
morceau baissé de 6 dB passait. `song1.mp3`, plus doux (−18 dB), passait aussi.

### Correctif

Dans `SpleeterStrategy`, si un modèle renvoie une valeur non finie, le bloc est
relancé avec une entrée deux fois plus faible (−6 dB), jusqu'à 8 fois (−48 dB). Seule
l'entrée des modèles est atténuée : les masques sont des rapports entre les quatre
estimations, ils ne changent pas, et ils s'appliquent toujours au spectrogramme
d'origine. Un morceau qui passait déjà suit exactement le même chemin qu'avant. La
barre d'état indique l'atténuation (« entrée atténuée de 6 dB »). Demucs n'est pas
concerné : il normalise déjà son entrée (moyenne et écart-type).

### Tests et vérifications

- `stem-separation-strategies.spec.ts` : un nouveau test simule un modèle qui déborde
  au-delà d'un seuil. Le bloc est relancé une fois, atténué de moitié, et les stems
  sont identiques à ceux d'une séparation sans débordement (écart < 1e-5). Le test de
  sortie toujours invalide vérifie les 9 essais, le message d'erreur et la libération
  de tous les tenseurs. `npm test` : 426 tests frontend dans 43 fichiers ;
  `npm run build` passe.
- Navigateur, mode Rapide : « Saturday » (4 min 29, niveau d'origine) se sépare en
  120 s au lieu d'échouer (116 s pour la version baissée de 6 dB à la main).
