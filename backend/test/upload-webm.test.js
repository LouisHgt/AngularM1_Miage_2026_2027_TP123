import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";

/*
 * Mission B5 : les prises du studio sont enregistrées par MediaRecorder, en WebM/Opus
 * dans Chrome, puis envoyées à la bibliothèque par la route d'upload existante.
 * Aucun MongoDB : GridFS et Track.create sont simulés.
 */
const SECRET = process.env.JWT_SECRET || "tp1-development-secret";
const USER_ID = new mongoose.Types.ObjectId().toString();
const AUTHORIZATION = { Authorization: `Bearer ${jwt.sign({ sub: USER_ID }, SECRET)}` };

let server, base;
const dbDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "db");

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test.afterEach(() => {
  mock.restoreAll();
  if (dbDescriptor) {
    Object.defineProperty(mongoose.connection, "db", dbDescriptor);
  } else {
    delete mongoose.connection.db;
  }
});

/**
 * Simule GridFS : une fausse base (le bucket n'y lit que ses deux collections) et
 * les méthodes du vrai `GridFSBucket` remplacées. Retient le fichier écrit et son type.
 */
function mockGridFs() {
  const written = { name: null, contentType: null, bytes: 0 };
  Object.defineProperty(mongoose.connection, "db", {
    value: { collection: () => ({}) },
    configurable: true,
    writable: true,
  });
  const bucket = mongoose.mongo.GridFSBucket.prototype;
  mock.method(bucket, "openUploadStream", (name, options) => {
    written.name = name;
    written.contentType = options.contentType;
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        written.bytes += chunk.length;
        callback();
      },
    });
    stream.id = new mongoose.Types.ObjectId();
    return stream;
  });
  mock.method(bucket, "delete", async () => {});
  return written;
}

function mockTrackCreate() {
  return mock.method(Track, "create", async (doc) => ({
    id: "piste-prise",
    toPublic: () => ({ id: "piste-prise", ...doc, ownerId: String(doc.ownerId) }),
  }));
}

function takeForm(type, name = "Morceau - Prise 1.webm") {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type }), name);
  form.append("title", "Morceau — Prise 1");
  return form;
}

test("upload : une prise WebM (MediaRecorder) est acceptée et stockée avec son type", async () => {
  const written = mockGridFs();
  const create = mockTrackCreate();

  const r = await fetch(`${base}/api/tracks`, {
    method: "POST",
    headers: AUTHORIZATION,
    body: takeForm("audio/webm"),
  });

  assert.equal(r.status, 201);
  const body = await r.json();
  assert.equal(body.mimeType, "audio/webm");
  assert.equal(body.title, "Morceau — Prise 1");
  assert.equal(written.contentType, "audio/webm");
  assert.equal(written.name, "Morceau - Prise 1.webm");
  assert.equal(written.bytes, 7);
  assert.equal(create.mock.callCount(), 1);
});

test("upload : un fichier qui n'est pas audio reste refusé", async () => {
  mockGridFs();
  const create = mockTrackCreate();

  const r = await fetch(`${base}/api/tracks`, {
    method: "POST",
    headers: AUTHORIZATION,
    body: takeForm("text/plain", "notes.txt"),
  });

  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { message: "Format audio non accepté" });
  assert.equal(create.mock.callCount(), 0);
});

test("upload : le type complet de MediaRecorder (avec codecs) est ramené à audio/webm par Multer", async () => {
  const written = mockGridFs();
  mockTrackCreate();

  const r = await fetch(`${base}/api/tracks`, {
    method: "POST",
    headers: AUTHORIZATION,
    body: takeForm("audio/webm;codecs=opus"),
  });

  assert.equal(r.status, 201);
  assert.equal((await r.json()).mimeType, "audio/webm");
  assert.equal(written.contentType, "audio/webm");
});
