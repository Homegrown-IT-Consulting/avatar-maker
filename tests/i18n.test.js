// UI text tests: node --test tests/i18n.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const I18N = require(path.join(SRC, 'i18n.js'));
const html = fs.readFileSync(path.join(SRC, 'app.html'), 'utf8');
const app = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const LANGS = ['nl', 'en', 'de'];

const keys = (l) => Object.keys(I18N[l]).sort();
const placeholders = (s) => (s.match(/\{[a-z]+\}/g) || []).sort().join(',');

test('NL, EN and DE have exactly the same keys', () => {
  assert.deepEqual(Object.keys(I18N).sort(), [...LANGS].sort());
  for (const l of ['en', 'de']) assert.deepEqual(keys(l), keys('nl'), l);
});

test('no empty strings and no leftover TODO text', () => {
  for (const l of LANGS) for (const [k, v] of Object.entries(I18N[l])) {
    assert.equal(typeof v, 'string', `${l}.${k}`);
    assert.ok(v.trim().length > 0, `${l}.${k} is empty`);
    assert.ok(!/TODO|XXX|lorem/i.test(v), `${l}.${k}`);
  }
});

test('{placeholders} are identical in every language', () => {
  for (const k of keys('nl')) for (const l of ['en', 'de']) assert.equal(placeholders(I18N[l][k]), placeholders(I18N.nl[k]), `${l}.${k}`);
});

test('every key used in the markup or in app.js exists', () => {
  const used = new Set();
  for (const m of html.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)) used.add(m[1]);
  for (const m of app.matchAll(/\bt\('([a-z_]+)'/g)) used.add(m[1]);
  // keys chosen by a condition: t(cond ? 'key_a' : 'key_b')
  for (const m of app.matchAll(/\bt\(([^()]*\?[^()]*)[,)]/g)) for (const q of m[1].matchAll(/'([a-z]+_[a-z_]+)'/g)) used.add(q[1]);
  assert.ok(used.size > 60, 'found only ' + used.size);
  for (const k of used) assert.ok(k in I18N.nl, 'missing key ' + k);
});

test('every key is used somewhere (no dead texts)', () => {
  const text = html + app;
  const dynamic = (k) => /^(p|e)_/.test(k);                     // preset names are built from the preset ids
  for (const k of keys('nl')) if (!dynamic(k)) assert.ok(text.includes("'" + k + "'") || text.includes('"' + k + '"'), 'unused key ' + k);
});

test('every preset id has a name in every language', () => {
  const ids = [...app.matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]);
  assert.ok(ids.length >= 16);
  for (const l of LANGS) for (const id of ids) assert.ok(('p_' + id) in I18N[l] || ('e_' + id) in I18N[l], `${l} ${id}`);
});

test('the Dutch defaults in the markup equal the NL dictionary (first paint = NL)', () => {
  for (const m of html.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]*)</g)) {
    const [, key, text] = m;
    if (key === 'lic_text') continue;
    assert.equal(text.trim(), I18N.nl[key], key);
  }
});

test('standard footer wording per language', () => {
  assert.equal(I18N.nl.credit, 'Een tool van Homegrown IT Consulting');
  assert.equal(I18N.en.credit, 'A tool by Homegrown IT Consulting');
  assert.equal(I18N.de.credit, 'Ein Tool von Homegrown IT Consulting');
  for (const l of LANGS) assert.match(I18N[l].lic_text, /EUPL-1\.2/);
});

test('no emoji or unusual symbols in UI texts', () => {
  for (const l of LANGS) for (const [k, v] of Object.entries(I18N[l])) assert.ok(!/\p{Extended_Pictographic}/u.test(v), `${l}.${k}`);
});
