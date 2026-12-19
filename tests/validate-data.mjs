#!/usr/bin/env node
// Valida assets/js/data.js y su coherencia con index.html y los recursos locales.
// Lo usa GitHub Actions despues de recolectar; tambien se puede lanzar a mano:
//   node tests/validate-data.mjs
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT = resolve(__dirname, '..');
const failures = [];
const check = (ok, msg) => {
  if (!ok) failures.push(msg);
};

const dataPath = join(PROJECT, 'assets', 'js', 'data.js');
const raw = readFileSync(dataPath, 'utf8');
let data;
try {
  data = JSON.parse(raw.replace(/^\s*window\.MOJIN_DATA\s*=\s*/, '').replace(/;\s*$/, ''));
} catch (err) {
  console.error(`data.js no es JSON valido: ${err.message}`);
  process.exit(1);
}

const sessions = Array.isArray(data.sessions) ? data.sessions : [];
const videos = Array.isArray(data.videos) ? data.videos : [];
const stats = data.stats || {};

check(sessions.length > 0, 'no hay sesiones');
check(
  typeof data.meta?.generatedAt === 'string' && !Number.isNaN(Date.parse(data.meta.generatedAt)),
  'meta.generatedAt invalido',
);
check(stats.sessions === sessions.length, `stats.sessions (${stats.sessions}) no coincide con sessions (${sessions.length})`);
check(typeof stats.hours === 'number' && stats.hours >= 0, 'stats.hours invalido');
check(typeof stats.youtubeSubs === 'number' && stats.youtubeSubs >= 0, 'stats.youtubeSubs invalido');
check(typeof stats.twitchFollowers === 'number' && stats.twitchFollowers >= 0, 'stats.twitchFollowers invalido');

const sessionIds = new Set();
for (const s of sessions) {
  if (!s || typeof s.id !== 'string' || !s.id) {
    failures.push('sesion sin id');
    continue;
  }
  if (sessionIds.has(s.id)) failures.push(`sesion duplicada: ${s.id}`);
  sessionIds.add(s.id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) failures.push(`sesion ${s.id} con fecha invalida: ${s.date}`);
  if (typeof s.title !== 'string' || !s.title) failures.push(`sesion ${s.id} sin titulo`);
  if (typeof s.audio !== 'string' || !/^https:\/\//.test(s.audio)) failures.push(`sesion ${s.id} sin audio https`);
  if (!Number.isFinite(s.duration) || s.duration < 0) failures.push(`sesion ${s.id} con duracion invalida`);
}

for (const f of Array.isArray(data.featured) ? data.featured : []) {
  if (!sessionIds.has(f.id)) failures.push(`destacado con sesion inexistente: ${f.id}`);
  if (f.local && !existsSync(join(PROJECT, ...f.local.split('/')))) failures.push(`falta portada local: ${f.local}`);
}

const videoIds = new Set();
for (const v of videos) {
  if (!v || typeof v.id !== 'string' || !v.id) {
    failures.push('video sin id');
    continue;
  }
  if (videoIds.has(v.id)) failures.push(`video duplicado: ${v.id}`);
  videoIds.add(v.id);
  if (typeof v.title !== 'string' || !v.title) failures.push(`video ${v.id} sin titulo`);
  if (!Number.isFinite(v.views) || v.views < 0) failures.push(`video ${v.id} con views invalidas: ${v.views}`);
  if (typeof v.url !== 'string' || !v.url.includes(v.id)) failures.push(`video ${v.id} con url invalida`);
  if (typeof v.thumb !== 'string' || !v.thumb) failures.push(`video ${v.id} sin miniatura`);
  else if (v.thumb.startsWith('assets/') && !existsSync(join(PROJECT, ...v.thumb.split('/'))))
    failures.push(`falta miniatura local: ${v.thumb}`);
}

const html = readFileSync(join(PROJECT, 'index.html'), 'utf8');
const version = createHash('sha1').update(raw).digest('hex').slice(0, 8);
check(html.includes(`assets/js/data.js?v=${version}`), `index.html no usa ?v=${version} para data.js (cache sin romper)`);
for (const asset of ['assets/js/app.js?v=', 'assets/css/main.css?v=']) {
  check(html.includes(asset), `index.html no tiene cache-busting para ${asset.replace('?v=', '')}`);
}

if (failures.length) {
  console.error(`VALIDACION CON ${failures.length} FALLO(S):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`VALIDACION OK: ${sessions.length} sesiones, ${videos.length} videos, data.js?v=${version}`);
