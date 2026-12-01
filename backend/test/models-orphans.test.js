import test, { mock } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";

// Aucun MongoDB ni accès à GitHub : les requêtes Mongoose et le `fetch` sortant sont simulés.
const SECRET = process.env.JWT_SECRET || "tp1-development-secret";
const USER_ID = new mongoose.Types.ObjectId().toString();
const TRACK_ID = new mongoose.Types.ObjectId().toString();
const AUTHORIZATION = { Authorization: `Bearer ${jwt.sign({ sub: USER_ID }, SECRET)}` };
const RELEASE =
  "https://github.com/LouisHgt/AngularM1_Miage_2026_2027_TP123/releases/download/v1.0-models";

const realFetch = globalThis.fetch;
let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());
test.afterEach(() => mock.restoreAll());

/** Simule GitHub, tout en laissant passer les appels du test vers le serveur local. */
function mockUpstream(handler) {
  const calls = [];
  mock.method(globalThis, "fetch", (url, options) => {
    if (String(url).startsWith(base)) return realFetch(url, options);
    calls.push(String(url));
    return handler(String(url));
  });
  return calls;
}

/** Simule `Track.findOne(...).select(...)` et espionne la suppression. */
function mockTrack(track) {
  const findOne = mock.method(Track, "findOne", () => ({ select: async () => track }));
  const deleteOne = mock.method(Track, "deleteOne", async () => ({ deletedCount: 1 }));
  return { findOne, deleteOne };
}

const orphan = { _id: TRACK_ID, id: TRACK_ID, gridFsId: undefined };

test("modèles : nom hors liste refusé sans appel à GitHub", async () => {
  const calls = mockUpstream(async () => new Response("inattendu"));

  const r = await fetch(`${base}/api/models/autre.onnx`);

  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { message: "Modèle inconnu" });
  assert.equal(calls.length, 0);
});

test("modèles : relaie le flux sans authentification", async () => {
  const calls = mockUpstream(
    async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-length": "3" } }),
  );

  const r = await fetch(`${base}/api/models/vocals.fp16.onnx`);

  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /application\/octet-stream/);
  assert.equal(r.headers.get("content-length"), "3");
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]);
  assert.deepEqual(calls, [`${RELEASE}/vocals.fp16.onnx`]);
});

test("modèles : erreur de GitHub transformée en 502", async () => {
  mockUpstream(async () => new Response("absent", { status: 404 }));

  const r = await fetch(`${base}/api/models/htdemucs.onnx`);

  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), { message: "Modèle IA indisponible" });
});

test("modèles : GitHub injoignable donne 500", async () => {
  mockUpstream(async () => {
    throw new TypeError("réseau coupé");
  });

  const r = await fetch(`${base}/api/models/bass.fp16.onnx`);

  assert.equal(r.status, 500);
});

test("piste orpheline : la lecture répond 410", async () => {
  mockTrack(orphan);

  const r = await fetch(`${base}/api/tracks/${TRACK_ID}/audio`, { headers: AUTHORIZATION });

  assert.equal(r.status, 410);
});

test("piste orpheline : la suppression retire la métadonnée et répond 204", async () => {
  const { findOne, deleteOne } = mockTrack(orphan);

  const r = await fetch(`${base}/api/tracks/${TRACK_ID}`, {
    method: "DELETE",
    headers: AUTHORIZATION,
  });

  assert.equal(r.status, 204);
  assert.deepEqual(findOne.mock.calls[0].arguments[0], { _id: TRACK_ID, ownerId: USER_ID });
  assert.equal(deleteOne.mock.callCount(), 1);
  assert.deepEqual(deleteOne.mock.calls[0].arguments[0], { _id: TRACK_ID });
});

test("piste d'un autre utilisateur ou inconnue : 404 et aucune suppression", async () => {
  const { deleteOne } = mockTrack(null);

  const r = await fetch(`${base}/api/tracks/${TRACK_ID}`, {
    method: "DELETE",
    headers: AUTHORIZATION,
  });

  assert.equal(r.status, 404);
  assert.equal(deleteOne.mock.callCount(), 0);
});

test("suppression orpheline sans JWT : 401 et aucune requête en base", async () => {
  const { findOne } = mockTrack(orphan);

  const r = await fetch(`${base}/api/tracks/${TRACK_ID}`, { method: "DELETE" });

  assert.equal(r.status, 401);
  assert.equal(findOne.mock.callCount(), 0);
});

test("échec GridFS : 500, métadonnée conservée et message exact", async () => {
  // Sans connexion MongoDB, l'accès à GridFS échoue réellement.
  const { deleteOne } = mockTrack({
    _id: TRACK_ID,
    id: TRACK_ID,
    gridFsId: new mongoose.Types.ObjectId(),
  });

  const r = await fetch(`${base}/api/tracks/${TRACK_ID}`, {
    method: "DELETE",
    headers: AUTHORIZATION,
  });

  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), {
    message: "Suppression impossible : le fichier audio n'a pas été supprimé, la piste est conservée",
  });
  assert.equal(deleteOne.mock.callCount(), 0);
});
