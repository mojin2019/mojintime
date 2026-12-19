#!/usr/bin/env node
// Recolector de datos de Mojin Time.
// Descarga Internet Archive, YouTube y Twitch, regenera assets/js/data.js,
// actualiza miniaturas/portadas locales y avisa de los cambios.
// Uso: node scripts/collect.mjs [--dry-run] [--result <archivo.json>]
// Codigos de salida: 0 = correcto (con o sin cambios), 1 = error fatal.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT = resolve(__dirname, '..');

const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
}
const RESULT_FILE = argValue('--result');
const DRY_RUN = args.includes('--dry-run');
const QUIET = args.includes('--quiet');

const IA_IDENTIFIER = 'mojin-time-la-carpa';
const BASE_URL = `https://archive.org/download/${IA_IDENTIFIER}/`;
const YT_CHANNEL_ID = 'UCedPSfiLFZMcHlkbmF7fM-w';
const YT_FEED_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${YT_CHANNEL_ID}`;
const TWITCH_LOGIN = 'mojintime';
const TWITCH_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const DATA_FILE = join(PROJECT, 'assets', 'js', 'data.js');
const INDEX_FILE = join(PROJECT, 'index.html');
const THUMBS_DIR = join(PROJECT, 'assets', 'img', 'yt');
const COVERS_DIR = join(PROJECT, 'assets', 'img', 'covers');

const warnings = [];
const log = (...a) => {
  if (!QUIET) console.error(...a);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findDevRoot() {
  const env = process.env.DEVROOT;
  if (env && existsSync(join(env, 'config', 'manifest.json'))) return env;
  let dir = PROJECT;
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, 'config', 'manifest.json'))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}
const DEV_ROOT = findDevRoot();

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

async function request(url, opts = {}) {
  const {
    as = 'text',
    headers = {},
    timeout = 30000,
    retries = 3,
    method = 'GET',
    body,
  } = opts;
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        body,
        redirect: 'follow',
        headers: { 'user-agent': UA, ...headers },
        signal: AbortSignal.timeout(timeout),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      if (as === 'json') return await res.json();
      if (as === 'buffer') return Buffer.from(await res.arrayBuffer());
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(1500 * attempt);
    }
  }
  throw new Error(`${url} -> ${lastErr?.message || lastErr}`);
}

/* ------------------------------------------------------------------ */
/* Internet Archive                                                    */
/* ------------------------------------------------------------------ */

function encodePath(name) {
  return encodeURIComponent(name);
}

function normalizeTitle(file) {
  let base = file.replace(/\.mp3$/i, '').replace(/\s+/g, ' ').trim();
  const m = base.match(/^Mojin Time\s*-\s*(.*)$/i);
  if (m) {
    let rest = m[1].trim();
    if (!/^La Carpa\b/i.test(rest)) rest = `La Carpa ${rest}`;
    base = `Mojin Time - ${rest}`;
  }
  return base;
}

function parseSessionDate(name, mtime) {
  const m = name.match(/(\d{1,2})[.\-](\d{1,2})[.\-](\d{4})/);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    const yyyy = Number(m[3]);
    const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (
      dt.getUTCFullYear() === yyyy &&
      dt.getUTCMonth() === mm - 1 &&
      dt.getUTCDate() === dd
    ) {
      return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }
  const t = Number(mtime);
  if (Number.isFinite(t) && t > 0) return new Date(t * 1000).toISOString().slice(0, 10);
  return null;
}

function durationLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 h 00 min';
  const minutes = Math.floor(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

function buildSessions(iaFiles) {
  const out = [];
  for (const f of iaFiles) {
    if (!/\.mp3$/i.test(f.name)) continue;
    const date = parseSessionDate(f.name, f.mtime);
    if (!date) {
      warnings.push(`Sesion sin fecha reconocible, se omite: ${f.name}`);
      continue;
    }
    const base = f.name.replace(/\.mp3$/i, '');
    const id = `s-${createHash('sha1').update(f.name).digest('hex').slice(0, 10)}`;
    const partMatch = f.name.match(/PART\s*(\d+)/i);
    const part = partMatch ? Number(partMatch[1]) : 0;
    const special = /ESPECIAL/i.test(f.name);
    const duration = Number.parseFloat(f.length);
    const size = Number.parseInt(f.size, 10);
    out.push({
      id,
      file: f.name,
      title: normalizeTitle(f.name),
      date,
      year: Number(date.slice(0, 4)),
      dateRaw: f.name,
      duration: Number.isFinite(duration) ? duration : 0,
      durationLabel: durationLabel(Number.isFinite(duration) ? duration : 0),
      size: Number.isFinite(size) ? size : 0,
      part,
      special,
      label: part > 0 ? `Parte ${part}` : special ? 'Especial' : 'Sesión completa',
      audio: BASE_URL + encodePath(f.name),
      download: BASE_URL + encodePath(f.name) + '?download=1',
      cover: BASE_URL + encodePath(`${base}.png`),
      spectrogram: BASE_URL + encodePath(`${base}_spectrogram.png`),
    });
  }
  return out;
}

function mergeSessions(prevSessions, freshSessions) {
  const prevByFile = new Map(prevSessions.map((s) => [s.file, s]));
  const freshByFile = new Map(freshSessions.map((s) => [s.file, s]));
  const prevOrder = prevSessions.map((s) => s.file).filter((f) => freshByFile.has(f));
  const known = new Set(prevOrder);
  const added = freshSessions
    .filter((s) => !known.has(s.file))
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  const merged = [...prevOrder.map((f) => freshByFile.get(f)), ...added];
  // Orden estable por fecha descendente: conserva el orden previo en empates.
  merged.sort((a, b) => b.date.localeCompare(a.date));
  return { sessions: merged, prevByFile, freshByFile };
}

/* ------------------------------------------------------------------ */
/* YouTube                                                             */
/* ------------------------------------------------------------------ */

function decodeXml(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number.parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseYouTubeFeed(xml) {
  const entries = [];
  const re = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const pick = (r) => {
      const x = block.match(r);
      return x ? x[1] : null;
    };
    const id = pick(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    if (!id) continue;
    const published = (pick(/<published>([^<]+)<\/published>/) ?? '').trim();
    const viewsRaw = pick(/<media:statistics[^>]*views="(\d+)"/);
    entries.push({
      id: id.trim(),
      title: decodeXml(pick(/<title>([\s\S]*?)<\/title>/) ?? '').trim(),
      published,
      views: viewsRaw != null ? Number.parseInt(viewsRaw, 10) : null,
    });
  }
  return entries;
}

function parseHumanCount(label) {
  const s = String(label).replace(/\u00a0/g, ' ').trim();
  const m = s.match(/([\d.,]+)\s*(mil|millones|k|m)?/i);
  if (!m) return null;
  const unit = (m[2] || '').toLowerCase();
  if (unit) {
    const n = Number.parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(n)) return null;
    const mult = unit === 'mil' || unit === 'k' ? 1000 : 1000000;
    return Math.round(n * mult);
  }
  const digits = m[1].replace(/[^\d]/g, '');
  return digits ? Number.parseInt(digits, 10) : null;
}

async function fetchWatchInfo(videoId) {
  const html = await request(
    `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=es`,
    {
      headers: { 'accept-language': 'es-ES,es;q=0.9,en;q=0.8' },
      timeout: 25000,
      retries: 2,
    },
  );
  let duration = null;
  const durMatch = html.match(/"lengthSeconds":"(\d+)"/);
  if (durMatch) {
    const n = Number.parseInt(durMatch[1], 10);
    if (Number.isFinite(n) && n >= 0) duration = n;
  }
  let subs = null;
  const subMatch =
    html.match(/subscriberCountText":\{[^}]*?accessibilityData":\{[^}]*?label":"([^"]+)"/) ||
    html.match(/"subscriberCountText":\{[^}]*?"simpleText":"([^"]+)"/);
  if (subMatch) subs = parseHumanCount(subMatch[1]);
  return { duration, subs };
}

function resolveFfmpeg() {
  const candidates = [];
  if (DEV_ROOT) candidates.push(join(DEV_ROOT, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe'));
  candidates.push('ffmpeg');
  for (const c of candidates) {
    if (c !== 'ffmpeg' && !existsSync(c)) continue;
    try {
      const r = spawnSync(c, ['-version'], { encoding: 'utf8', timeout: 15000 });
      if (r.status === 0) return c;
    } catch {
      /* sigue */
    }
  }
  return null;
}

async function downloadThumbJpeg(videoId) {
  const urls = [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 3000 || buf[0] !== 0xff || buf[1] !== 0xd8) continue;
      return buf;
    } catch {
      /* prueba la siguiente */
    }
  }
  return null;
}

function convertThumbToWebp(ffmpeg, jpegBuf, outPath, tmpDir, videoId) {
  mkdirSync(tmpDir, { recursive: true });
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const tmpJpg = join(tmpDir, `thumb-${stamp}.jpg`);
  const tmpWebp = join(tmpDir, `thumb-${stamp}.webp`);
  try {
    writeFileSync(tmpJpg, jpegBuf);
    const r = spawnSync(
      ffmpeg,
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        tmpJpg,
        '-vf',
        'scale=960:540:force_original_aspect_ratio=increase,crop=960:540',
        '-frames:v',
        '1',
        '-c:v',
        'libwebp',
        '-quality',
        '80',
        '-compression_level',
        '4',
        tmpWebp,
      ],
      { encoding: 'utf8', timeout: 60000 },
    );
    if (r.status !== 0 || !existsSync(tmpWebp) || statSync(tmpWebp).size < 1000) {
      warnings.push(`No se pudo convertir la miniatura de ${videoId}: ${(r.stderr || r.error || '').toString().slice(0, 200)}`);
      return false;
    }
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, readFileSync(tmpWebp));
    return true;
  } finally {
    rmSync(tmpJpg, { force: true });
    rmSync(tmpWebp, { force: true });
  }
}

/* ------------------------------------------------------------------ */
/* Twitch                                                              */
/* ------------------------------------------------------------------ */

async function fetchTwitch() {
  const body = JSON.stringify([
    {
      query:
        `query { user(login: "${TWITCH_LOGIN}") { followers { totalCount } lastBroadcast { id startedAt title } } }`,
    },
  ]);
  const json = await request('https://gql.twitch.tv/gql', {
    method: 'POST',
    as: 'json',
    body,
    timeout: 25000,
    retries: 3,
    headers: { 'client-id': TWITCH_CLIENT_ID, 'content-type': 'application/json' },
  });
  const user = Array.isArray(json) ? json[0]?.data?.user : json?.data?.user;
  if (!user) throw new Error('Twitch GQL devolvio un usuario vacio');
  return {
    followers: Number.isFinite(user.followers?.totalCount) ? user.followers.totalCount : null,
    lastBroadcast: user.lastBroadcast?.startedAt || null,
    lastBroadcastTitle: user.lastBroadcast?.title || null,
  };
}

/* ------------------------------------------------------------------ */
/* Utilidades de datos                                                 */
/* ------------------------------------------------------------------ */

function loadPreviousData() {
  const src = readFileSync(DATA_FILE, 'utf8');
  const json = src.replace(/^\s*window\.MOJIN_DATA\s*=\s*/, '').replace(/;\s*$/, '');
  return JSON.parse(json);
}

function serializeData(data) {
  return `window.MOJIN_DATA = ${JSON.stringify(data, null, 2)};\n`;
}

function md5(buf) {
  return createHash('md5').update(buf).digest('hex');
}

function relPath(abs) {
  return abs.slice(PROJECT.length + 1).replace(/\\/g, '/');
}

/* ------------------------------------------------------------------ */
/* Recoleccion                                                        */
/* ------------------------------------------------------------------ */

async function main() {
  const prev = loadPreviousData();
  if (!prev || !Array.isArray(prev.sessions)) throw new Error('data.js previo no tiene sesiones');

  const changedFiles = new Set();
  const newThumbs = [];

  /* --- Internet Archive (critico) --- */
  const ia = await request(`https://archive.org/metadata/${IA_IDENTIFIER}`, {
    as: 'json',
    timeout: 45000,
    retries: 3,
  });
  if (!ia || !Array.isArray(ia.files)) throw new Error('Internet Archive no devolvio la lista de archivos');
  const iaMp3 = ia.files.filter((f) => /\.mp3$/i.test(f.name));
  if (iaMp3.length === 0) throw new Error('Internet Archive no devolvio MP3');
  const freshSessions = buildSessions(ia.files);
  const { sessions } = mergeSessions(prev.sessions, freshSessions);

  /* --- YouTube (no critico) --- */
  let videos = Array.isArray(prev.videos) ? prev.videos.map((v) => ({ ...v })) : [];
  const prevVideoById = new Map(videos.map((v) => [v.id, v]));
  const prevSubs = prev.stats?.youtubeSubs;
  let youtubeSubs = Number.isFinite(prevSubs) ? prevSubs : null;
  try {
    const feedXml = await request(YT_FEED_URL, {
      timeout: 30000,
      retries: 3,
      headers: { 'accept-language': 'es-ES,es;q=0.9' },
    });
    const entries = parseYouTubeFeed(feedXml);
    if (entries.length === 0) throw new Error('feed de YouTube vacio');

    const watchCache = new Map();
    const getWatch = async (id) => {
      if (watchCache.has(id)) return watchCache.get(id);
      try {
        const info = await fetchWatchInfo(id);
        watchCache.set(id, info);
        return info;
      } catch (err) {
        warnings.push(`YouTube: no se pudo leer ${id}: ${err.message}`);
        watchCache.set(id, null);
        return null;
      }
    };

    const ffmpeg = resolveFfmpeg();
    // En local (DEV-ROOT) los temporales viven en ROOT\temp; en GitHub Actions
    // no hay DEV-ROOT y se usa la carpeta temporal del runner, fuera del repo.
    const tmpDir = DEV_ROOT
      ? join(DEV_ROOT, 'temp', 'mojintime-update')
      : join(tmpdir(), 'mojintime-update');
    const nextVideos = [];

    for (const entry of entries) {
      const old = prevVideoById.get(entry.id) || null;
      const date = entry.published ? entry.published.slice(0, 10) : old?.date || '';
      const thumbRel = `assets/img/yt/${entry.id}.webp`;
      const thumbAbs = join(PROJECT, 'assets', 'img', 'yt', `${entry.id}.webp`);
      const thumbMissing = !existsSync(thumbAbs);

      let duration = old && Number.isFinite(old.duration) && old.duration > 0 ? old.duration : null;
      if (duration == null) {
        const info = await getWatch(entry.id);
        if (info && Number.isFinite(info.duration)) duration = info.duration;
      }
      duration = duration ?? 0;

      const views =
        Number.isFinite(entry.views) ? entry.views : old && Number.isFinite(old.views) ? old.views : 0;

      let thumb = thumbRel;
      if (thumbMissing) {
        if (DRY_RUN) {
          newThumbs.push(thumbRel);
          changedFiles.add(thumbRel);
        } else if (ffmpeg) {
          const jpeg = await downloadThumbJpeg(entry.id);
          if (jpeg && convertThumbToWebp(ffmpeg, jpeg, thumbAbs, tmpDir, entry.id)) {
            newThumbs.push(thumbRel);
            changedFiles.add(thumbRel);
          } else {
            warnings.push(`No se pudo descargar la miniatura de ${entry.id}; se usa la remota`);
            thumb = `https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg`;
          }
        } else {
          warnings.push('ffmpeg no disponible; no se convierten miniaturas nuevas');
          thumb = `https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg`;
        }
      }

      nextVideos.push({
        id: entry.id,
        title: entry.title || old?.title || `Video ${entry.id}`,
        published: entry.published || old?.published || '',
        date,
        duration,
        minutes: Math.round(duration / 60),
        views,
        thumb,
        url: `https://www.youtube.com/watch?v=${entry.id}`,
      });
    }

    // Suscriptores: se lee de la pagina de algun video (normalmente el primero).
    for (const entry of entries.slice(0, 4)) {
      const info = await getWatch(entry.id);
      if (info && Number.isFinite(info.subs)) {
        youtubeSubs = info.subs;
        break;
      }
    }

    videos = nextVideos;
  } catch (err) {
    warnings.push(`YouTube: se conservan los datos anteriores (${err.message})`);
  }

  /* --- Twitch (no critico) --- */
  const prevStats = prev.stats || {};
  let twitchFollowers = Number.isFinite(prevStats.twitchFollowers) ? prevStats.twitchFollowers : 0;
  let lastBroadcast = prevStats.lastBroadcast || null;
  let lastBroadcastTitle = prevStats.lastBroadcastTitle || '';
  try {
    const tw = await fetchTwitch();
    if (Number.isFinite(tw.followers)) twitchFollowers = tw.followers;
    if (tw.lastBroadcast) lastBroadcast = tw.lastBroadcast;
    if (tw.lastBroadcastTitle) lastBroadcastTitle = tw.lastBroadcastTitle;
  } catch (err) {
    warnings.push(`Twitch: se conservan los datos anteriores (${err.message})`);
  }

  /* --- Estadisticas --- */
  const sumDuration = sessions.reduce((a, s) => a + s.duration, 0);
  const sumSize = sessions.reduce((a, s) => a + s.size, 0);
  const durationSeconds = Math.round(sumDuration * 10) / 10;
  const sizeBytes = sumSize;
  const sizeGB = Math.round((sizeBytes / 1073741824) * 100) / 100;
  const yearCounts = {};
  for (const s of sessions) yearCounts[String(s.year)] = (yearCounts[String(s.year)] || 0) + 1;
  const years = Object.keys(yearCounts).sort((a, b) => Number(a) - Number(b));
  const sortedYearsCounts = {};
  for (const y of years) sortedYearsCounts[y] = yearCounts[y];
  const dates = sessions.map((s) => s.date).sort();
  const stats = {
    sessions: sessions.length,
    hours: Math.floor(durationSeconds / 3600),
    durationSeconds,
    sizeGB,
    sizeBytes,
    twitchFollowers,
    youtubeSubs: Number.isFinite(youtubeSubs) ? youtubeSubs : 0,
    years,
    yearCounts: sortedYearsCounts,
    firstDate: dates[0] || '',
    latestDate: dates[dates.length - 1] || '',
    lastBroadcast,
    lastBroadcastTitle,
  };

  /* --- Destacados --- */
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  let featured = (Array.isArray(prev.featured) ? prev.featured : [])
    .filter((f) => sessionById.has(f.id))
    .map((f) => ({ ...f }));
  const latestSession = sessions[0];
  const latestEntry = featured.find((f) => f.tag === 'La última' || f.tag === 'La ultima');
  if (latestEntry) {
    latestEntry.id = latestSession.id;
    latestEntry.local = 'assets/img/covers/cover-latest.png';
  } else {
    featured.unshift({ id: latestSession.id, tag: 'La última', local: 'assets/img/covers/cover-latest.png' });
  }

  /* --- Portadas locales (solo destacados con copia local) --- */
  const iaMd5ByName = new Map(ia.files.map((f) => [f.name, f.md5]));
  for (const f of featured) {
    if (!f.local) continue;
    const session = sessionById.get(f.id);
    if (!session) continue;
    const pngName = session.file.replace(/\.mp3$/i, '.png');
    const expected = iaMd5ByName.get(pngName);
    if (!expected) continue;
    const dest = join(PROJECT, ...f.local.split('/'));
    const local = existsSync(dest) ? readFileSync(dest) : null;
    if (local && md5(local) === expected) continue;
    if (DRY_RUN) {
      changedFiles.add(f.local);
      continue;
    }
    try {
      const buf = await request(BASE_URL + encodePath(pngName), { as: 'buffer', timeout: 30000, retries: 2 });
      if (md5(buf) === expected) {
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, buf);
        changedFiles.add(f.local);
      } else {
        warnings.push(`La portada ${pngName} no coincide con el md5 de Internet Archive; se conserva la local`);
      }
    } catch (err) {
      warnings.push(`No se pudo actualizar ${f.local}: ${err.message}`);
    }
  }

  /* --- Nuevo data.js --- */
  const nowIso = new Date().toISOString();
  const nextData = {
    meta: { ...prev.meta, generatedAt: prev.meta?.generatedAt || nowIso },
    site: prev.site,
    stats,
    featured,
    sessions,
    videos,
    quote: prev.quote,
  };
  const dataChanged = JSON.stringify(nextData) !== JSON.stringify(prev);
  nextData.meta.generatedAt = nowIso;

  let newDataHash = null;
  if (dataChanged) {
    const serialized = serializeData(nextData);
    newDataHash = createHash('sha1').update(serialized).digest('hex').slice(0, 8);
    changedFiles.add('assets/js/data.js');
    if (!DRY_RUN) writeFileSync(DATA_FILE, serialized, 'utf8');

    // Cache-busting del data.js en index.html
    const html = readFileSync(INDEX_FILE, 'utf8');
    const re = /(assets\/js\/data\.js\?v=)([A-Za-z0-9._-]+)/;
    if (re.test(html)) {
      const nextHtml = html.replace(re, (_, prefix) => prefix + newDataHash);
      if (nextHtml !== html) {
        changedFiles.add('index.html');
        if (!DRY_RUN) writeFileSync(INDEX_FILE, nextHtml, 'utf8');
      }
    } else {
      warnings.push('index.html no tiene assets/js/data.js?v=...; no se pudo romper la cache');
    }
  }

  const prevFiles = new Set(prev.sessions.map((s) => s.file));
  const nextFiles = new Set(sessions.map((s) => s.file));
  const prevVideoIds = new Set((prev.videos || []).map((v) => v.id));
  const nextVideoIds = new Set(videos.map((v) => v.id));
  const newSessions = sessions
    .filter((s) => !prevFiles.has(s.file))
    .map((s) => ({ id: s.id, title: s.title, date: s.date, durationLabel: s.durationLabel }));
  const removedSessions = prev.sessions.filter((s) => !nextFiles.has(s.file)).map((s) => s.file);
  const newVideos = videos
    .filter((v) => !prevVideoIds.has(v.id))
    .map((v) => ({ id: v.id, title: v.title, date: v.date }));
  const removedVideos = (prev.videos || []).filter((v) => !nextVideoIds.has(v.id)).map((v) => v.id);

  const changed = dataChanged || changedFiles.size > 0;
  return {
    ok: true,
    dryRun: DRY_RUN,
    changed,
    dataChanged,
    changedFiles: [...changedFiles].sort(),
    generatedAt: nowIso,
    summary: {
      sessions: sessions.length,
      videos: videos.length,
      newSessions,
      removedSessions,
      newVideos,
      removedVideos,
      newThumbs,
      stats: {
        hours: stats.hours,
        sizeGB: stats.sizeGB,
        twitchFollowers: stats.twitchFollowers,
        youtubeSubs: stats.youtubeSubs,
        lastBroadcast: stats.lastBroadcast,
        lastBroadcastTitle: stats.lastBroadcastTitle,
      },
    },
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Ejecucion                                                           */
/* ------------------------------------------------------------------ */

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let result;
  try {
    result = await main();
    log(
      `[collect] sesiones=${result.summary.sessions} videos=${result.summary.videos} ` +
        `nuevasSesiones=${result.summary.newSessions.length} nuevosVideos=${result.summary.newVideos.length} ` +
        `cambiado=${result.changed}${result.dryRun ? ' (dry-run)' : ''}`,
    );
    for (const w of warnings) log(`[collect] aviso: ${w}`);
    if (RESULT_FILE) {
      mkdirSync(dirname(RESULT_FILE), { recursive: true });
      writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2), 'utf8');
    }
  } catch (err) {
    result = {
      ok: false,
      changed: false,
      error: err?.message || String(err),
      warnings,
    };
    console.error(`[collect] ERROR: ${result.error}`);
    if (RESULT_FILE) {
      try {
        mkdirSync(dirname(RESULT_FILE), { recursive: true });
        writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2), 'utf8');
      } catch {
        /* nada */
      }
    }
    process.exitCode = 1;
  }
}

export {
  buildSessions,
  durationLabel,
  mergeSessions,
  normalizeTitle,
  parseHumanCount,
  parseYouTubeFeed,
};
