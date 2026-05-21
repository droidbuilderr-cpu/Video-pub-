// Single-pass composer: 10 clips + ASS subtitles + music -> final MP4.
// Optimised for speed: no intermediate per-beat encodes, everything in one
// ffmpeg filter_complex graph.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  loadEnv, ensureDir, runFFmpeg, probeDuration,
  ROOT, log,
} from './utils.js';

loadEnv();

const ASSETS = resolve(ROOT, 'assets');
const CLIPS  = resolve(ASSETS, 'clips');
const FONTS  = resolve(ASSETS, 'fonts');
const BUILD  = resolve(ROOT, 'build');
const DIST   = resolve(ROOT, 'dist');
ensureDir(BUILD);
ensureDir(DIST);

const W = 1080, H = 1920, FPS = 30;
const XFADE = 0.4;

const script = JSON.parse(readFileSync(resolve(ROOT, 'script.json'), 'utf8'));

// ============================================================
// Color grading per beat
// ============================================================
const GRADES = {
  darken: 'eq=contrast=1.08:saturation=0.7:brightness=-0.04,colorbalance=rs=-0.05:bs=0.05',
  lift:   'eq=contrast=1.05:saturation=1.18:brightness=0.03,colorbalance=gs=0.04',
  warm:   'eq=contrast=1.10:saturation=1.25,colorbalance=rs=0.08:gs=0.02:bs=-0.05',
  vivid:  'eq=contrast=1.12:saturation=1.30:brightness=0.02',
};

// ============================================================
// ASS subtitle generation (Tunisian Arabic)
// ============================================================
const STYLE_DEFS = [
  // Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour,
  // Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle,
  // BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
  ['hookRed',      'Tajawal Black', 110, '&H00FFFFFF&', '&H000000FF&', '&H003B3B82&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 5, 2, 5, 60, 60, 0, 1],
  ['subtitle',     'Tajawal Bold',  78,  '&H00FFFFFF&', '&H000000FF&', '&H00000000&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 4, 2, 2, 60, 60, 220, 1],
  ['headline',     'Tajawal Black', 96,  '&H00FFFFFF&', '&H000000FF&', '&H00000000&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 5, 3, 5, 60, 60, 0, 1],
  ['headlineGold', 'Tajawal Black', 110, '&H001FA8E0&', '&H000000FF&', '&H00000000&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 5, 4, 5, 60, 60, 0, 1],
  ['brandHuge',    'Tajawal Black', 200, '&H001FA8E0&', '&H000000FF&', '&H00000000&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 6, 4, 5, 60, 60, 0, 1],
  ['brandBig',     'Tajawal Black', 160, '&H001FA8E0&', '&H000000FF&', '&H00000000&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 6, 4, 5, 60, 60, -200, 1],
  ['brandSub',     'Tajawal Bold',  64,  '&H00FFFFFF&', '&H000000FF&', '&H00000000&', '&H80000000&', -1, 1, 0, 0, 100, 100, 8, 0, 1, 4, 2, 5, 60, 60, -380, 1],
  ['brandTag',     'Tajawal Bold',  60,  '&H0096DBC4&', '&H000000FF&', '&H00000000&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 4, 2, 2, 60, 60, 280, 1],
  ['ingredient',   'Tajawal Black', 92,  '&H00FFFFFF&', '&H000000FF&', '&H00000000&', '&HC0000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 5, 3, 2, 60, 60, 240, 1],
  ['checkLine',    'Tajawal Bold',  72,  '&H00FFFFFF&', '&H000000FF&', '&H00000000&', '&HC0000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 4, 2, 7, 60, 60, 380, 1],
  ['checkLine2',   'Tajawal Bold',  72,  '&H00FFFFFF&', '&H000000FF&', '&H00000000&', '&HC0000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 4, 2, 7, 60, 60, 280, 1],
  ['checkLine3',   'Tajawal Bold',  72,  '&H00FFFFFF&', '&H000000FF&', '&H00000000&', '&HC0000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 4, 2, 7, 60, 60, 180, 1],
  ['ctaPill',      'Tajawal Black', 84,  '&H00FFFFFF&', '&H000000FF&', '&H00198754&', '&H80000000&', -1, 0, 0, 0, 100, 100, 0, 0, 1, 8, 4, 2, 80, 80, 140, 1],
];

function fmtTime(sec) {
  if (sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

function buildAss() {
  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...STYLE_DEFS.map((s) => 'Style: ' + s.join(',')),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events = [];
  for (const beat of script.beats) {
    for (const line of beat.lines) {
      const startAbs = beat.start + line.in;
      const endAbs   = beat.start + line.out;
      const tags = `\\fad(220,220)\\fscx96\\fscy96\\t(0,260,\\fscx100\\fscy100)`;
      events.push(
        `Dialogue: 0,${fmtTime(startAbs)},${fmtTime(endAbs)},${line.style},,0,0,0,,{${tags}}${line.text}`
      );
    }
  }
  return head.join('\n') + '\n' + events.join('\n') + '\n';
}

// ============================================================
// Per-input filter chain (fast, no zoompan)
//   - trim slice
//   - scale to slightly oversized so we can pan (Ken Burns)
//   - crop with t-based motion
//   - eq grade
//   - setsar / setpts / fps for xfade compatibility
// ============================================================
function inputFilter(beat, idx) {
  const grade = GRADES[beat.filter] || GRADES.lift;
  // Direction of pan alternates
  const dir = idx % 4; // 0: pan-up, 1: pan-down, 2: pan-left, 3: pan-right
  const dur = beat.duration;
  // Oversize 8% so we have travel room
  const SW = Math.round(W * 1.08);
  const SH = Math.round(H * 1.08);
  let cropX = '(in_w-out_w)/2';
  let cropY = '(in_h-out_h)/2';
  // Slight motion (~4% travel over the beat duration) — feels premium without
  // the cost of zoompan.
  const trav = `(in_w-out_w)`; // total travel range horizontally
  const travV = `(in_h-out_h)`;
  if (dir === 0) cropY = `${travV}*(1 - t/${dur})*0.5 + ${travV}*0.25`;
  if (dir === 1) cropY = `${travV}*(t/${dur})*0.5 + ${travV}*0.25`;
  if (dir === 2) cropX = `${trav}*(1 - t/${dur})*0.5 + ${trav}*0.25`;
  if (dir === 3) cropX = `${trav}*(t/${dur})*0.5 + ${trav}*0.25`;

  return [
    `setpts=PTS-STARTPTS`,
    `fps=${FPS}`,
    `scale=w='if(gt(a,${W}/${H}),-2,${SW})':h='if(gt(a,${W}/${H}),${SH},-2)'`,
    `crop=${W}:${H}:x='${cropX}':y='${cropY}'`,
    grade,
    `format=yuv420p`,
    `setsar=1`,
  ].join(',');
}

// ============================================================
// xfade chain
// ============================================================
function buildXfadeChain(beats) {
  // Each input clip is sliced to (beat.duration + XFADE). With xfade overlap of
  // XFADE between consecutive clips, the final timeline lines up such that
  // beat[i] is fully visible at script.start[i]..script.start[i]+duration[i].
  const parts = [];
  let lastLabel = 'v0';
  // Cumulative output time at which each xfade begins.
  let cumulative = beats[0].duration; // == sliceLen[0] - XFADE
  for (let i = 1; i < beats.length; i++) {
    const offset = cumulative.toFixed(3);
    const out = i === beats.length - 1 ? 'vchain' : `v${i}c`;
    const transitions = ['fade', 'fade', 'fadeblack', 'fade', 'fade', 'fade', 'fade', 'fade', 'circleopen', 'fade'];
    const trans = transitions[i % transitions.length];
    parts.push(`[${lastLabel}][v${i}]xfade=transition=${trans}:duration=${XFADE}:offset=${offset}[${out}]`);
    lastLabel = out;
    cumulative += beats[i].duration;
  }
  return { filter: parts.join(';'), finalLabel: 'vchain', finalDuration: cumulative + XFADE };
}

// ============================================================
// Main
// ============================================================
async function main() {
  log.step('Generating ASS subtitles (Tunisian Arabic)');
  const ass = buildAss();
  const assPath = resolve(BUILD, 'subs.ass');
  writeFileSync(assPath, ass, 'utf8');
  log.ok(`subs.ass · ${ass.split('\n').length} lines · ${script.beats.reduce((n, b) => n + b.lines.length, 0)} dialogue events`);

  log.step('Building single-pass filter graph');
  const beats = script.beats;
  const inputs = [];
  const inputFilters = [];

  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i];
    const inFile = resolve(CLIPS, `beat-${String(beat.id).padStart(2, '0')}.mp4`);
    if (!existsSync(inFile)) throw new Error(`Missing clip: ${inFile}`);
    const srcDur = await probeDuration(inFile);
    // Pad each slice by XFADE so the xfade overlaps don't shorten the final.
    const sliceDur = beat.duration + XFADE;
    const safeStart = Math.max(0, (srcDur - sliceDur) / 2);
    inputs.push('-ss', safeStart.toFixed(3), '-t', sliceDur.toFixed(3), '-i', inFile);
    inputFilters.push(`[${i}:v]${inputFilter(beat, i)}[v${i}]`);
  }

  const { filter: xfadeChain, finalLabel, finalDuration } = buildXfadeChain(beats);
  log.info(`xfade chain final duration: ${finalDuration.toFixed(2)}s (target ${script.meta.totalDuration}s)`);

  // Subtitles
  const escAss     = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
  const escFontsDir = FONTS.replace(/\\/g, '/').replace(/:/g, '\\:');
  const subFilter = `[${finalLabel}]subtitles='${escAss}':fontsdir='${escFontsDir}'[vfinal]`;

  // Audio
  const musicPath = resolve(ASSETS, 'music.mp3');
  let audioInput = [];
  let audioFilter = '';
  const totalDur = script.meta.totalDuration;
  if (existsSync(musicPath)) {
    audioInput = ['-stream_loop', '-1', '-i', musicPath];
    const audioIdx = beats.length;
    audioFilter =
      `[${audioIdx}:a]atrim=duration=${totalDur},` +
      `afade=t=in:st=0:d=0.6,` +
      `afade=t=out:st=${(totalDur - 1.2).toFixed(2)}:d=1.2,` +
      `volume=0.55[aout]`;
  } else {
    // Synth fallback: gentle hopeful pad (A3 + E4 + light tremolo).
    audioInput = [
      '-f', 'lavfi', '-t', String(totalDur), '-i', 'sine=frequency=220:sample_rate=48000',
      '-f', 'lavfi', '-t', String(totalDur), '-i', 'sine=frequency=329.63:sample_rate=48000',
    ];
    const a0 = beats.length;
    const a1 = beats.length + 1;
    audioFilter =
      `[${a0}:a]aformat=sample_fmts=fltp[aa];` +
      `[${a1}:a]aformat=sample_fmts=fltp[ab];` +
      `[aa][ab]amix=inputs=2:weights=1.0 0.6[mix];` +
      `[mix]tremolo=f=0.25:d=0.2,lowpass=f=1500,highpass=f=80,volume=0.18,` +
      `afade=t=in:st=0:d=1.0,afade=t=out:st=${(totalDur - 1.5).toFixed(2)}:d=1.5[aout]`;
  }

  const fullFilter = [
    inputFilters.join(';'),
    xfadeChain,
    subFilter,
    audioFilter,
  ].join(';');

  // Save filter graph for debugging
  writeFileSync(resolve(BUILD, 'filter.txt'), fullFilter);

  const outFile = resolve(DIST, 'teryaq-bio-40s.mp4');
  log.step('Rendering final MP4 (single ffmpeg pass)');
  log.info(`output: ${outFile.replace(ROOT, '.')}`);
  log.info(`resolution: ${W}x${H}@${FPS}  ·  duration: ${totalDur}s`);

  const t0 = Date.now();
  await runFFmpeg([
    '-y',
    ...inputs,
    ...audioInput,
    '-filter_complex', fullFilter,
    '-map', '[vfinal]',
    '-map', '[aout]',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '21',
    '-pix_fmt', 'yuv420p',
    '-r', String(FPS),
    '-c:a', 'aac',
    '-b:a', '160k',
    '-ar', '48000',
    '-shortest',
    '-movflags', '+faststart',
    '-t', String(totalDur),
    '-threads', '0',
    outFile,
  ], { silent: false });

  const dt = ((Date.now() - t0) / 1000).toFixed(1);
  const dur = await probeDuration(outFile);
  log.ok(`done in ${dt}s · ${outFile.replace(ROOT, '.')} · ${dur.toFixed(2)}s`);

  // Poster frame
  const posterPath = resolve(DIST, 'poster.jpg');
  await runFFmpeg(['-y', '-ss', '14', '-i', outFile, '-frames:v', '1', '-q:v', '2', posterPath], { silent: true });
  log.ok(`poster: ${posterPath.replace(ROOT, '.')}`);
}

main().catch((err) => {
  log.err(err.message);
  process.exit(1);
});
