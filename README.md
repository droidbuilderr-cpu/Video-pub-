# Teryaq Bio — Anti Douleur (Tunisian Arabic 40s ad)

A 40-second vertical (1080×1920) social-media-ready promo video for **Teryaq Bio** (an
all-natural pain relief product), in **Tunisian Arabic dialect (Derja)**. The pipeline
fetches authentic stock footage from Pexels, applies broadcast-style color grading and
Ken-Burns motion, burns in Tunisian Arabic captions with Tajawal Black, and ships a
polished MP4 ready to download and post.

## Final video

- **File:** [`dist/teryaq-bio-40s.mp4`](dist/teryaq-bio-40s.mp4)
- **Spec:** 1080×1920, 30 fps, H.264 (yuv420p) + AAC, 40.00 s, ~19 MB
- **Poster:** [`dist/poster.jpg`](dist/poster.jpg)

## Script (Tunisian Derja)

| # | Time | Visual | On-screen text |
|---|------|--------|----------------|
| 1 | 0–4s | Knee-pain closeup | وجع في ركبتك؟ في ضهرك؟ في كتفك؟ 😣 |
| 2 | 4–8s | Senior with back pain | كل نهار نفس القصة؟ والدوا ما عادش ينفع... |
| 3 | 8–13s | Olive grove / herbs | كان نقلك إلي الحلّ موجود في الطبيعة؟ 🌿 |
| 4 | 13–19s | Calm green nature | **ترياق بيو** · Anti Douleur · 100% طبيعي 🇹🇳 |
| 5 | 19–21.3s | Turmeric powder | مستخلص الكركم الطبيعي |
| 6 | 21.3–23.7s | Aloe vera plant | الألوفيرا |
| 7 | 23.7–26s | Camphor / essential oil | الكافور الطبيعي |
| 8 | 26–32s | Active happy senior | ✓ مفعول فيسع · ✓ بلا أعراض جانبية · ✓ للعيلة الكل |
| 9 | 32–37s | Happy family | ارجع لراحتك... ارجع لحياتك ❤️ |
| 10 | 37–40s | Soft nature backdrop | ترياق بيو · راحتك معانا · 📞 اطلب توا! |

Style/dialect notes: uses authentic Tunisian Derja phrasing — "نهار", "فيسع", "توا",
"ضهر", "الدوا", "العيلة" — rather than Modern Standard Arabic.

## How to regenerate

```bash
# 1. Install ffmpeg 7+ (with libass) and Node 22+
# 2. Set your Pexels API key
cp .env.example .env
# edit .env: PEXELS_API_KEY=your_key_here

# 3. Install deps
npm install

# 4. Fetch stock clips + Tajawal fonts + music
npm run fetch

# 5. Render the final MP4
npm run render
# → dist/teryaq-bio-40s.mp4
```

`npm run build` runs both steps in sequence. `npm run clean` wipes generated artifacts.

## Pipeline

```
script.json ──► src/fetch.js ──► assets/clips/*.mp4
                                  assets/fonts/Tajawal-*.ttf
                                  assets/music.mp3
                       │
                       ▼
                src/render.js (single ffmpeg pass)
                ├── per-clip: trim + scale + center-crop + Ken-Burns pan
                ├──           color grade (darken / lift / warm / vivid)
                ├── xfade chain with mixed transitions
                ├── ASS subtitle burn-in (Tajawal Black, RTL Arabic via libass)
                └── music: loops + fade-in/out + ducking
                       │
                       ▼
                dist/teryaq-bio-40s.mp4
```

## Credits

Stock footage from [Pexels](https://pexels.com) — see
[`assets/credits.json`](assets/credits.json) for per-clip attribution. Tajawal font by
Boutros and Bahij (SIL OFL). Background music from Pixabay Music (royalty-free).
