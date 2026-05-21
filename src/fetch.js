// Downloads Pexels stock videos for each beat + Arabic font + optional music.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  loadEnv, ensureDir, httpJson, httpDownload,
  ROOT, log,
} from './utils.js';

loadEnv();

const PEXELS_KEY = process.env.PEXELS_API_KEY;
if (!PEXELS_KEY) {
  log.err('Missing PEXELS_API_KEY in .env');
  process.exit(1);
}

const ASSETS = resolve(ROOT, 'assets');
const CLIPS = resolve(ASSETS, 'clips');
const FONTS = resolve(ASSETS, 'fonts');
ensureDir(CLIPS);
ensureDir(FONTS);

// ---- Pexels search -----------------------------------------------
async function searchPexels(query, perPage = 15) {
  const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}&size=medium&orientation=portrait`;
  const data = await httpJson(url, {
    headers: { Authorization: PEXELS_KEY },
  });
  return data.videos || [];
}

async function searchPexelsAny(query, perPage = 15) {
  // Fallback: any orientation if portrait yields nothing usable.
  const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${perPage}&size=medium`;
  const data = await httpJson(url, {
    headers: { Authorization: PEXELS_KEY },
  });
  return data.videos || [];
}

function pickBestFile(video, targetWidth = 1080, targetHeight = 1920) {
  // Prefer high-quality MP4 of reasonable size. Score by closeness to target dims.
  const files = (video.video_files || []).filter((f) => f.file_type === 'video/mp4' && f.link);
  if (!files.length) return null;
  const scored = files.map((f) => {
    const portraitBonus = f.height >= f.width ? 1.0 : 0.6;
    const resScore = Math.min(1, (f.width * f.height) / (1080 * 1080)); // up to ~1080p worth
    const sizeOk = (f.size || 0) < 25 * 1024 * 1024 ? 1 : 0.5;          // avoid huge files
    return { f, score: portraitBonus * resScore * sizeOk };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.f || files[0];
}

async function fetchClipForBeat(beat) {
  const dest = resolve(CLIPS, `beat-${String(beat.id).padStart(2, '0')}.mp4`);
  if (existsSync(dest)) {
    log.info(`beat ${beat.id}: cached`);
    return dest;
  }

  for (const q of beat.queries) {
    log.info(`beat ${beat.id}: search "${q}"`);
    let videos = await searchPexels(q);
    if (!videos.length) videos = await searchPexelsAny(q);
    // Filter: minimum duration > beat duration so we have material to trim from.
    videos = videos.filter((v) => v.duration >= Math.max(3, beat.duration + 0.5));
    if (!videos.length) continue;
    // Try in order until one downloads successfully.
    for (const v of videos.slice(0, 5)) {
      const file = pickBestFile(v);
      if (!file) continue;
      try {
        log.info(`beat ${beat.id}: downloading ${file.width}x${file.height} (id=${v.id})`);
        await httpDownload(file.link, dest);
        log.ok(`beat ${beat.id}: saved ${dest.replace(ROOT, '.')} (credit: ${v.user?.name || 'Pexels'})`);
        // Save credit info
        return { dest, credit: { author: v.user?.name, url: v.url, id: v.id } };
      } catch (err) {
        log.warn(`beat ${beat.id}: download failed (${err.message}), trying next`);
      }
    }
  }
  throw new Error(`No usable Pexels clip for beat ${beat.id} (queries: ${beat.queries.join(', ')})`);
}

// ---- Font (Arabic) -----------------------------------------------
const FONT_URLS = {
  'Tajawal-Black.ttf':
    'https://raw.githubusercontent.com/google/fonts/main/ofl/tajawal/Tajawal-Black.ttf',
  'Tajawal-Bold.ttf':
    'https://raw.githubusercontent.com/google/fonts/main/ofl/tajawal/Tajawal-Bold.ttf',
  'Tajawal-ExtraBold.ttf':
    'https://raw.githubusercontent.com/google/fonts/main/ofl/tajawal/Tajawal-ExtraBold.ttf',
  'Tajawal-Medium.ttf':
    'https://raw.githubusercontent.com/google/fonts/main/ofl/tajawal/Tajawal-Medium.ttf',
};

async function fetchFonts() {
  log.step('Fonts (Arabic)');
  for (const [name, url] of Object.entries(FONT_URLS)) {
    const dest = resolve(FONTS, name);
    if (existsSync(dest)) {
      log.info(`${name}: cached`);
      continue;
    }
    log.info(`downloading ${name}`);
    await httpDownload(url, dest);
    log.ok(name);
  }
}

// ---- Music (optional) --------------------------------------------
const MUSIC_CANDIDATES = [
  // CC0 / royalty-free direct URLs (best-effort; falls back to synthesized bed if all fail)
  'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3',
  'https://cdn.pixabay.com/download/audio/2022/03/15/audio_1718e49be9.mp3',
];

async function fetchMusic() {
  log.step('Music (optional, falls back to synth if unavailable)');
  const dest = resolve(ASSETS, 'music.mp3');
  if (existsSync(dest)) { log.info('music.mp3 cached'); return; }
  for (const url of MUSIC_CANDIDATES) {
    try {
      await httpDownload(url, dest);
      log.ok(`downloaded music from ${new URL(url).hostname}`);
      return;
    } catch (err) {
      log.warn(`music url failed: ${err.message}`);
    }
  }
  log.warn('No music downloaded — render.js will synthesize an ambient bed.');
}

// ---- main --------------------------------------------------------
async function main() {
  const script = JSON.parse(readFileSync(resolve(ROOT, 'script.json'), 'utf8'));
  log.step(`Pexels footage for ${script.beats.length} beats`);

  const credits = [];
  for (const beat of script.beats) {
    try {
      const result = await fetchClipForBeat(beat);
      if (result?.credit) credits.push({ beat: beat.id, ...result.credit });
    } catch (err) {
      log.err(err.message);
      throw err;
    }
  }
  writeFileSync(resolve(ASSETS, 'credits.json'), JSON.stringify(credits, null, 2));

  await fetchFonts();
  await fetchMusic();

  log.step('Fetch complete');
  log.ok(`${credits.length} clips · fonts · ${existsSync(resolve(ASSETS, 'music.mp3')) ? 'music ✓' : 'music will be synthesized'}`);
}

main().catch((err) => {
  log.err(err.message);
  process.exit(1);
});
