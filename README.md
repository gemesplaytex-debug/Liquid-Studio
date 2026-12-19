<div align="center">

# Liquid Studio

**Open-source WebGL2 Motion Design, Liquid Glass & Interactive Website Builder.**

Create refractive Liquid Glass graphics, gooey metaballs, beat-reactive motion edits, and export them as **60/120 FPS H.264 + AAC `.mp4` videos** or **interactive standalone HTML / React / ZIP websites**.

[![Live Demo](https://img.shields.io/badge/Try_Live_Demo-GitHub_Pages-3b82f6?style=for-the-badge&logo=googlechrome&logoColor=white)](https://gemesplaytex-debug.github.io/Liquid-Studio/)
[![Download Windows .exe](https://img.shields.io/badge/Download_Windows-.exe_(Portable)-10b981?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/gemesplaytex-debug/Liquid-Studio/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-64748b?style=for-the-badge)](LICENSE)

<br/>

![Liquid Studio Metaballs & Liquid Glass Demo](docs/demo.gif)

</div>

---

## Editor Interface (EN / RU)

![Liquid Studio Editor](docs/screenshot-editor.png)

---

## Core Features

### Rendering & Shaders (WebGL2 / GLSL ES 3.00)
- **Liquid Glass & Frosted Glass** — Multi-pass separable Gaussian blur pyramid (`1/2`, `1/4`, `1/8` FBOs), dome-profile optical refraction without grid artifacts, RGB chromatic dispersion, and studio specular highlights.
- **Metaballs (Gooey Merge)** — 4 independent smooth-minimum (`smin`) merge groups (`G1`–`G4`) where shapes organically pull together and fuse, including Liquid Glass, gradients, strokes, and clipping masks.
- **11 Parametric & Editable SDF Shapes** — Rect, Circle, Capsule, Squircle (Apple), Polygon, Star, Ring, Heart, Sparkle/Diamond, animated Blob, and **Pen Tool (`custom-poly`)** with on-canvas draggable vertices.
- **Liquid Glass Text & SVG** — Render any of 16 Google Fonts (Latin + Cyrillic) or imported `.svg` logos directly as refractive Liquid Glass.
- **Clipping Masks (`media-mask`)** — Play images or videos inside any SDF shape and inside fused metaballs.
- **Pseudo-3D Perspective Tilt** — Keyframeable `Rotate X/Y` + live cursor-reactive `3D Hover Tilt`.
- **Scene Camera & Motion Blur** — Camera `Zoom`, `Pan X/Y`, `Roll`, `Handheld Shake`, **Bass-Reactive Audio Shake**, and 4-sample sub-frame temporal Motion Blur.

### Timeline, Animation & Audio
- **Keyframe Timeline** — Unlimited duration (`1–600s`), `24 / 30 / 60 / 120 FPS`, `Auto-Key`, layer clip ranges (`inTime` / `outTime`), and enter/exit transitions (`fade`, `blur`, `pop`, `slide-up`, `slide-down`).
- **Visual Graph Editor** — Interactive `cubic-bezier` handle editor with easing presets.
- **Anchor Points (3×3) & Parenting** — Attach layers to parent layers; transforms propagate in both editor and exported sites.
- **Web Audio Engine** — Load `.mp3` / `.wav` tracks with timeline waveform, automatic Beat Markers, and 60 Hz FFT bass energy driving scale, glow, refraction, and camera shake.

### Interactive Website Builder & Export
- **Dedicated Site Builder Mode** — One-click interactive glass blocks (modals, 3D hover cards, navbars, axis-locked sliders) and collapsible Layer Groups.
- **Pages / Artboards + Magic Move** — Define multiple screens and smoothly spring-morph shared layers between them via `switch-page` actions.
- **Action Chains & Physics** — `click`, `hover`, `drag` (axis lock `X`/`Y`/`both`, spring-back, movement bounds), `cursor-follow`, delayed multi-step chains (`transform`, `show`/`hide`, `play-range`, `switch-page`, `open-url`), and **ScrollTrigger**.
- **Bilingual UI (`EN` / `RU`)** — Auto-detects browser language with 1-click toggle in the top bar.
- **Export Formats**:
  - **MP4 Video** — Frame-accurate H.264 + AAC audio muxing via WebCodecs (`VideoEncoder` + `AudioEncoder` + `mp4-muxer`).
  - **Standalone `index.html`** — Zero-dependency interactive WebGL2 website.
  - **React / Next.js Component** — Ready-to-drop `'use client'` `.tsx` component.
  - **ZIP Bundle** — Complete archive with `index.html`, `LiquidScene.tsx`, `.liquid.json`, and `README.md`.
  - **Project Files** — Save/load `.liquid.json` + automatic `localStorage` recovery.

![Standalone Exported Scene with Clipping Mask & Pen Polygon](docs/screenshot-site.png)

---

## Quick Start

### 1. Try Instantly in Your Browser
Open **[Live Demo](https://gemesplaytex-debug.github.io/Liquid-Studio/)** — runs 100% locally on your GPU, no sign-up required.

### 2. Download Windows Portable `.exe`
Grab the latest **`Liquid-Studio.exe`** from **[GitHub Releases](https://github.com/gemesplaytex-debug/Liquid-Studio/releases/latest)** — single self-contained file, no installation needed.

### 3. Run / Build From Source
```bash
git clone https://github.com/gemesplaytex-debug/Liquid-Studio.git
cd Liquid-Studio
npm install

# Web dev server (http://localhost:5173)
npm run dev

# Desktop app (Electron)
npm run desktop

# Build single portable Windows .exe -> release/Liquid-Studio.exe
npm run dist:win
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Space` | Play / Pause timeline |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo |
| `Ctrl + D` | Duplicate selected layer |
| `Ctrl + S` | Save project (`.liquid.json`) |
| `Delete` / `Backspace` | Delete selected layer |
| `Shift` + Drag Resize | Lock aspect ratio |
| `Shift` + Drag Rotate | Snap rotation to `15°` |

---

## Tech Stack
- **UI**: React 19, TypeScript, Vite 8, Lucide Icons
- **Graphics**: Custom WebGL2 / GLSL ES 3.00 SDF & Blur Pyramid Engine
- **Media**: WebCodecs (`VideoEncoder` / `AudioEncoder`), `mp4-muxer`, Web Audio API, `jszip`
- **Desktop**: Electron (privileged `app://` secure context for full WebCodecs + WebGL2 support)

---

## License

[MIT](LICENSE)
