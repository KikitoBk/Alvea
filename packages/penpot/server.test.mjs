// The in-browser Penpot server, outside a browser: node --test.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as server from './dist/server.js';

const ID = 'c0a80101-0000-4000-8000-00000000000a';
const ROOT = '00000000-0000-0000-0000-000000000000';
/** Penpot speaks "verbose" transit: JSON with ~: for keywords and ~u for ids. */
const ask = (name, params = {}, query = {}) => {
  const r = server.call(name, Object.keys(params).length ? JSON.stringify(params) : null, query);
  return { status: r.status, body: JSON.parse(r.body), changed: r.changed };
};
const rect = (id, x, w) => {
  const y = 0;
  const p = (px, py) => ({ '~#point': { '~:x': px, '~:y': py } });
  return {
    '~#shape': {
      '~:id': `~u${id}`, '~:name': 'Rectangle', '~:type': '~:rect', '~:x': x, '~:y': y, '~:width': w, '~:height': 50, '~:rotation': 0,
      '~:selrect': { '~#rect': { '~:x': x, '~:y': y, '~:width': w, '~:height': 50, '~:x1': x, '~:y1': y, '~:x2': x + w, '~:y2': y + 50 } },
      '~:points': [p(x, y), p(x + w, y), p(x + w, y + 50), p(x, y + 50)],
      '~:transform': { '~#matrix': { '~:a': 1, '~:b': 0, '~:c': 0, '~:d': 1, '~:e': 0, '~:f': 0 } },
      '~:transform-inverse': { '~#matrix': { '~:a': 1, '~:b': 0, '~:c': 0, '~:d': 1, '~:e': 0, '~:f': 0 } },
      '~:parent-id': `~u${ROOT}`, '~:frame-id': `~u${ROOT}`, '~:fills': [], '~:strokes': [], '~:flip-x': null, '~:flip-y': null,
    },
  };
};
const pageOf = (file) => file['~:data']['~:pages'][0].slice(2);
const update = (revn, page, id, vern = 0) =>
  ask('update-file', {
    '~:id': `~u${ID}`, '~:session-id': `~u${ID}`, '~:revn': revn, '~:vern': vern,
    '~:changes': [{ '~:type': '~:add-obj', '~:id': `~u${id}`, '~:page-id': `~u${page}`, '~:frame-id': `~u${ROOT}`, '~:parent-id': `~u${ROOT}`, '~:obj': rect(id, 10, 100) }],
  });

test('a new design opens empty, takes changes, and comes back the same', () => {
  server.open(ID, null, { name: 'Écran d’accueil' });
  const file = ask('get-file', {}, { id: ID }).body;
  assert.equal(file['~:name'], 'Écran d’accueil');
  const page = pageOf(file);
  const shape = 'c0a80101-0000-4000-8000-0000000000ff';
  const saved = update(0, page, shape);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.changed, [ID]);
  const text = server.dump(ID);
  server.close(ID);
  assert.equal(ask('get-file', {}, { id: ID }).status, 404);
  server.open(ID, text, { name: 'Renommé' });
  const again = ask('get-file', {}, { id: ID }).body;
  assert.equal(again['~:revn'], 1);
  assert.equal(again['~:name'], 'Renommé');
  assert.ok(JSON.stringify(again).includes(shape));
});

test('a change made from an older version is refused, and says so', () => {
  const page = pageOf(ask('get-file', {}, { id: ID }).body);
  const r = update(9, page, 'c0a80101-0000-4000-8000-0000000000fe');
  assert.equal(r.status, 400);
  assert.equal(r.body['~:code'], '~:revn-conflict');
  assert.equal(update(1, page, 'c0a80101-0000-4000-8000-0000000000fe', 3).body['~:code'], '~:vern-conflict');
});

test('a version is kept, and can be gone back to', () => {
  const kept = ask('create-file-snapshot', { '~:file-id': `~u${ID}`, '~:label': 'Avant' }).body;
  const page = pageOf(ask('get-file', {}, { id: ID }).body);
  update(1, page, 'c0a80101-0000-4000-8000-0000000000fd');
  assert.ok(server.dump(ID).includes('0000000000fd'));
  const back = ask('restore-file-snapshot', { '~:file-id': `~u${ID}`, '~:id': kept['~:id'] });
  assert.equal(back.status, 200);
  const file = ask('get-file', {}, { id: ID }).body;
  assert.equal(file['~:vern'], 1);
  assert.ok(!JSON.stringify(file['~:data']).includes('0000000000fd'));
  assert.equal(ask('get-file-snapshots', {}, { 'file-id': ID }).body.length, 2);
});

test('pictures are known by their hash, and what Alvéa lacks is refused cleanly', () => {
  const made = JSON.parse(server.addMedia(ID, { name: 'photo', width: 10, height: 20, mtype: 'image/png', hash: 'abc', isLocal: true }).body);
  const seen = server.describe(ID);
  assert.equal(seen.media[0].hash, 'abc');
  assert.equal(`~u${seen.media[0].id}`, made['~:id']);
  assert.equal(ask('create-team', { '~:name': 'x' }).body['~:code'], '~:method-not-available');
});

test('a design leaves as a .penpot archive, shapes and pictures included', () => {
  const picture = new Blob(['image'], { type: 'image/png' });
  const files = new Map(server.toPenpot(ID, new Map([['abc', picture]])));
  const manifest = JSON.parse(files.get('manifest.json'));
  assert.equal(manifest.type, 'penpot/export-files');
  assert.equal(manifest.files[0].id, ID);
  const paths = [...files.keys()];
  assert.ok(paths.some((p) => p.startsWith(`files/${ID}/pages/`) && p.endsWith('0000000000ff.json')), paths.join('\n'));
  assert.equal(files.get(paths.find((p) => /^objects\/.*\.png$/.test(p))), picture);
});
