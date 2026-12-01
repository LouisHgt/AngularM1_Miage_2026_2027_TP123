# WebJam Studio — Guitar Practice Cloud

Mini projet M1 MIAGE, Technologies Web 2026–2027 (TP1 à TP4). À partir du prototype
des TP (comptes, upload et écoute de fichiers audio), nous avons fait une application
orientée musique : un studio de répétition dans le navigateur.

**Vidéo de démonstration (2 min)** : <https://panfael.ovh/demo/>

**Version rendue** : tag [`v1.0.1`](https://github.com/LouisHgt/AngularM1_Miage_2026_2027_TP123/tree/v1.0.1) sur `main`.

## Groupe

- Louis Huguet
- Rémi Dalmasso--Herrera
- Maria

## Fonctionnalités

| Mission | Fonctionnalité |
|---|---|
| A1 | Lecture multipiste synchronisée, formes d'onde, règle de temps |
| A2 | Console de mixage : volume, balance, mute, solo par piste |
| A3 | Chaîne d'effets par piste : EQ graphique éditable, filtre, compresseur, reverb, distorsion, delay |
| A4 | Boucle A–B sans coupure, tracée à la souris sur une piste |
| A5 | Vitesse et tonalité indépendantes (Signalsmith Stretch) |
| B1 | Séparation en stems (voix, batterie, basse, autres) par IA dans le navigateur : Spleeter ou Demucs |
| B2 | Brouillon des stems gardé dans le navigateur (IndexedDB) |
| B3 | Vu-mètres stéréo et spectre de fréquences en temps réel |
| B4 | Entrée live (guitare, micro) avec sa propre chaîne d'effets et écoute en direct |
| B5 | Enregistrement de prises calées sur le morceau, sauvegarde dans la bibliothèque |
| Bonus | Fond animé WebGL qui réagit à la musique (butterchurn) |

Le détail du travail, les choix techniques et les résultats des tests sont dans
[REPORT.md](REPORT.md). L'usage de l'IA est décrit dans
[RAPPORT_IA_MODELE.md](RAPPORT_IA_MODELE.md).

## Prérequis

- Node.js 22 ou plus récent ;
- un compte MongoDB Atlas par binôme ;
- Git et un navigateur récent.
- Un IDE de qualité
- Recommandé : un abonnement à un assistant IA.

Consulter [ATLAS_SETUP.md](ATLAS_SETUP.md) pour créer la base de données.

## Démarrer le backend

```bash
cd backend
cp .env.example .env
```

Renseigner dans `.env` l’URI MongoDB Atlas et le secret JWT. Ne jamais publier
ce fichier ni copier un secret dans le code Angular.

```bash
npm install
npm start
```

Le backend écoute normalement sur `http://localhost:3000`.

## Démarrer le frontend

Dans un autre terminal :

```bash
cd frontend-starter
npm install
npm start
```

Ouvrir `http://localhost:4200`. Le compte de démonstration est
`demo@example.com` / `Demo1234!`.

## Séparation des pistes (studio)

Depuis la bibliothèque, « Ouvrir dans le studio », puis « Séparer les stems ». Le
studio produit quatre pistes : voix, batterie, basse et autres. Le calcul se fait dans
le navigateur.

| Mode | Modèles | Premier téléchargement |
|---|---|---|
| Rapide | Spleeter, quatre modèles | environ 80 Mo |
| Qualité | Demucs, un modèle | environ 316 Mo |

- Le backend doit être lancé et avoir accès à Internet pour le premier téléchargement :
  il relaie les modèles depuis la release GitHub. Ils sont ensuite gardés dans le
  navigateur (IndexedDB).
- Le mode Qualité est nettement plus lent et gourmand en mémoire (environ 1,4 Go au
  chargement du modèle, mesuré en Node). Sur un ordinateur peu puissant, fermer les
  applications inutiles.
- « Écouter » joue une piste à la fois, avec une barre de position (écoute provisoire).
- Les stems sont enregistrés en brouillon et rechargés à la réouverture du studio du
  même morceau. Le brouillon reste dans ce navigateur, sur cet ordinateur : environ
  170 Mo pour 4 minutes de musique, 3 brouillons au maximum (le plus ancien est
  remplacé). Le bouton « Supprimer le brouillon » l'efface.
- Les détails techniques et les limites sont dans [REPORT.md](REPORT.md).

## Documents de travail

- [SUJET_ETUDIANT_TP1.md](SUJET_ETUDIANT_TP1.md), [SUJET_ETUDIANT_TP2.md](SUJET_ETUDIANT_TP2.md) et [SUJET_ETUDIANT_TP3.md](SUJET_ETUDIANT_TP3.md) : missions des trois séances ;
- [API_CONTRACT.md](API_CONTRACT.md) : endpoints, authentification et formats échangés ;
- [RAPPORT_IA_MODELE.md](RAPPORT_IA_MODELE.md) : modèle de compte rendu.
- [CONSEILS_POUR_UTIISER_ASSISTANT_AI.md](CONSEILS_POUR_UTIISER_ASSISTANT_AI.md) : utiliser correctement un assistant IA, quel que soit l’outil choisi.

Le backend contient également ses propres consignes pour les assistants :
[`backend/AGENTS.md`](backend/AGENTS.md), [`backend/CLAUDE.md`](backend/CLAUDE.md),
[`backend/GEMINI.md`](backend/GEMINI.md) et
[`backend/best-practices.md`](backend/best-practices.md). Elles couvrent
Node.js, Express, Mongoose, MongoDB, l’authentification, Multer, les uploads,
les logs et les tests.

Les fichiers audio présents dans `frontend-starter/fichiers-audio-de-test/` sont
des fixtures fournies pour les essais. Aucun fichier uploadé, dossier de
dépendances (`node_modules`), fichier `.env` ou identifiant local n’est inclus.
