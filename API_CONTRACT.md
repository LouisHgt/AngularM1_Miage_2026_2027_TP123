# Contrat HTTP - TP1

Base : `/api`. Sauf santé, inscription, connexion et téléchargement des modèles, envoyer `Authorization: Bearer <token>`.

Le contrat HTTP ne dépend pas du choix de persistance : le backend utilise Mongoose et MongoDB. Les utilisateurs, les métadonnées et les octets des fichiers audio sont stockés dans MongoDB ; les audios sont enregistrés dans le bucket GridFS `audio` (`audio.files` et `audio.chunks`). Aucun chemin de fichier local n'est nécessaire.

| Méthode | Route | Requête | Réponse principale |
|---|---|---|---|
| GET | `/health` | - | `{ "status": "ok" }` |
| POST | `/auth/register` | `{name,email,password}` | `201 {token,user}` |
| POST | `/auth/login` | `{email,password}` | `200 {token,user}` |
| GET | `/users/me` | JWT | `200 User` |
| PUT | `/users/me` | `{name}` + JWT | `200 User` |
| GET | `/tracks?page=1&limit=5` | JWT | `Page<Track>` |
| POST | `/tracks` | multipart : `audio`, `title` | `201 Track` |
| GET | `/tracks/:id/audio` | JWT | flux audio |
| DELETE | `/tracks/:id` | JWT | `204` (bonus) |
| GET | `/models/:name` | - (publique) | `200` flux binaire du modèle ONNX |

`Page<Track>` contient `items`, `page`, `limit`, `total` et `pages`. Formats acceptés : MP3, WAV, OGG, M4A et WebM, 25 Mo maximum.

## Modèles de séparation audio : `GET /models/:name`

Le backend relaie les modèles ONNX depuis la release GitHub `v1.0-models` du projet, car
le navigateur ne peut pas les télécharger directement (CORS).

- **Authentification** : aucune.
- **Paramètre** `name` (chemin), limité à cette liste : `vocals.fp16.onnx`,
  `drums.fp16.onnx`, `bass.fp16.onnx`, `other.fp16.onnx`, `htdemucs.onnx`.
- **Corps de requête** : aucun.
- **Réponse** : `200`, `Content-Type: application/octet-stream`, avec `Content-Length`
  quand GitHub le fournit. Environ 20 Mo par modèle `fp16`, 316 Mo pour `htdemucs.onnx`.
- **Erreurs** : `404 {"message":"Modèle inconnu"}` si le nom n'est pas dans la liste ;
  `502 {"message":"Modèle IA indisponible"}` si GitHub répond par une erreur ; `500` si
  GitHub est injoignable.

## Pistes orphelines

Une piste est orpheline quand sa métadonnée n'a pas de fichier GridFS associé.

- `GET /tracks/:id/audio` répond `410` : le fichier doit être réimporté.
- `DELETE /tracks/:id` supprime la métadonnée et répond `204`.

Dans les deux cas, la piste doit appartenir à l'utilisateur (sinon `404`).

Si la suppression du fichier GridFS d'une piste échoue, `DELETE /tracks/:id` répond
`500 {"message":"Suppression impossible : le fichier audio n'a pas été supprimé, la piste est conservée"}`
et la métadonnée est conservée.

## Erreurs

Erreurs courantes : `400` validation, `401` authentification, `404` ressource, `409` email déjà utilisé, `410` ancienne piste à réimporter dans GridFS.
