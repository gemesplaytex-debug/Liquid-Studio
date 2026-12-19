# Liquid Studio — Project Memory & Architecture (v5)

**Путь проекта:** `D:\claude-sonnet\liquid-studio`
**Стек:** Vite 8 + React 19 + TypeScript + WebGL2 (GLSL ES 3.00) + Web Audio API + WebCodecs (`mp4-muxer`) + `jszip` + `lucide-react`
**Dev-сервер:** `http://localhost:5173` (`npm run dev`), веб-сборка `npm run build` (`tsc && vite build`), десктоп-режим `npm run desktop`, сборка одного `.exe` `npm run dist:win`.
**Portable `.exe`:** `D:\claude-sonnet\liquid-studio\release\Liquid-Studio.exe` (~107 MB, Electron + privileged `app://liquid-studio` secure context → WebGL2, WebCodecs H.264/AAC и `localStorage` проверены `--smoke-test`, exit code `0`, 0 консольных ошибок).
**GitHub готовность:** `https://github.com/gemesplaytex-debug/Liquid-Studio` (живое демо: `https://gemesplaytex-debug.github.io/Liquid-Studio/`, релиз `v1.0.0` с `Liquid-Studio.exe` 107.1 МБ, `README.md` с анимированным `docs/demo.gif` + EN-скриншотами + бейджами, `EN / RU` i18n с автоопределением языка браузера в `src/i18n.tsx`, `LICENSE` MIT, `.github/workflows/deploy-pages.yml`, `.github/workflows/release-desktop.yml`).
**Статус проверки (v5):** `tsc && vite build` — 0 ошибок (`dist/` готов); headless Edge проверен на `http://localhost:5173` и на сгенерированном standalone `index.html` (`custom-poly` + `media-mask` + `pages/Magic Move` + `camera`) — 0 ошибок JS/WebGL; `release/Liquid-Studio.exe --smoke-test` — `ok: true`, exit `0`.

### Ключевые файлы проекта
- `electron/main.cjs` — Electron main process с privileged `app://liquid-studio/` схемой (secure context для WebCodecs/WebGL2) и `--smoke-test`
- `build/icon.ico` & `build/icon.png` — иконка приложения Windows
- `src/types.ts` — типы слоёв, `CameraState`, `ScenePage`, `PageLayerSnapshot`, `InteractionStep` (`switch-page`, `custom-poly`, `media-mask`)
- `src/App.tsx` — состояние сцены, Undo/Redo, автосохранение (`normalizeScene`), Pages/Magic Move, превью-физика сайта, экспорт PNG/MP4
- `src/engine/webglRenderer.ts` — WebGL2 SDF-рендерер, Multi-Pass Blur FBO, `sdCustomPoly`, `media-mask`, Camera transform, 4-sample Motion Blur
- `src/engine/audioEngine.ts` — Web Audio API, waveform, Beat Markers, FFT bass energy, `getAudioBuffer()` для MP4
- `src/engine/exporter.ts` — H.264 + AAC MP4 (`mp4-muxer`), standalone `index.html`, React `.tsx`, ZIP
- `src/components/CanvasViewport.tsx` — холст, gizmo, `.pages-bar`, перетаскиваемые вершины `custom-poly`
- `src/components/SettingsModal.tsx` — окно настроек (⚙): язык `EN / RU`, качество превью (`50% / 75% / 100%`), фон холста (`Dot Grid / Grid / Solid`), магнит к центру, контуры вне холста, автосохранение + сброс проекта, горячие клавиши и WebGL2/WebCodecs статус
- `src/i18n.tsx` — двуязычная локализация `EN / RU` с автоопределением языка браузера и кнопкой переключения в TopBar
- `src/components/RightInspector.tsx` — вкладочный Pro Studio инспектор (`Дизайн | Анимация | Сайт`, `Фон & Эффекты | Камера`)
- `src/styles.css` — плоский тёмно-графитовый Pro Studio UI (`#0c0d10` / `#141519` / `#1c1e24`, `#3b82f6`)

---

## Что реализовано (v1 → v4)

### 1. Графический движок (`src/engine/webglRenderer.ts`)
- **Multi-Pass Separable Gaussian / Dual Kawase Blur FBO пирамида** (`1/2`, `1/4`, `1/8` с `GL_MIRRORED_REPEAT`) — идеально гладкий блюр без пикселизации.
- **10 SDF-фигур** (`rect`, `circle`, `capsule` с разблокированным `cornerRadius`, `squircle`, `polygon`, `star`, `ring`, `heart`, `diamond`, `blob` анимированный).
- **Metaballs / Gooey Merge (`sminBlend`)** — 4 независимые группы слияния (`G1..G4`), фигуры тянутся друг к другу и срастаются (включая Liquid Glass, градиенты, блики и обводки).
- **Liquid Glass & Frosted материалы** — центрально-разностные нормали (без сетки на высоком преломлении), купольный профиль линзы, RGB-дисперсия, студийные Френелевские блики.
- **Liquid Glass / Frosted Text и SVG** — рендер в альфа-маску `uGlassTextTex` + мягкую карту `uGlassTextSoftTex` (с индивидуальной прозрачностью каждого слоя в маске, чтобы слои не гасили друг друга).
- **Псевдо-3D Perspective Tilt** (`tiltX`, `tiltY` + `hover3DTilt` к курсору) с динамическим сдвигом студийного блика на стекле.
- **10 фонов**: `mesh`, `aurora`, `plasma`, `cyber-grid`, `dots`, `linear`, `radial`, `solid`, `image`, `video` (с анимацией и скоростью) + видео-слои (`trimStart`, `playbackRate`).

### 2. Анимация, таймлайн и аудио (`src/engine/easing.ts`, `src/engine/audioEngine.ts`, `src/components/Timeline.tsx`)
- Неограниченная длительность (`1..600s`), выбор FPS (`24/30/60/120`), Auto-Key, авто-фиксация стартового ключа `0s` при постановке ключа в середине.
- **Визуальный Graph Editor** (`src/components/GraphEditorModal.tsx`) с двумя перетаскиваемыми ручками `cubic-bezier` и 6 пресетами.
- **Появление / исчезновение (`inTime`, `outTime`)** + эффекты входа/выхода (`fade`, `blur`, `pop`, `slide-up`, `slide-down`) + клип-полосы на таймлайне.
- **Якорная точка (Anchor 3×3)** и **Parenting (`parentId`)** — перемещение/вращение/масштаб родителя двигает привязанных детей и в редакторе, и на сайте.
- **Аудиодорожка (Web Audio API)** — Waveform на таймлайне, авто-детектор Beat Markers, 60 Hz кривая энергии басов (`audioScale`, `audioGlow`, `audioRefraction`), работающая и при покадровом рендере MP4.

### 3. Интерактивный билдер сайтов и экспорт (`src/components/SiteBuilderPanel.tsx`, `src/engine/siteBlocks.ts`, `src/engine/exporter.ts`)
- Отдельный режим **«Билдер сайтов»** с готовыми интерактивными окнами-блоками в 1 клик (модальное окно с текстом и крестиком `✕`, 3D-карточка, Navbar, слайдер по оси X).
- **Окна / Группы слоёв (`groups`)** — сворачиваемые цветные папки с общей видимостью.
- **Триггеры сайта**: `click`, `hover`, `drag` (блокировка оси `X`/`Y`/`both`, `dragSpringBack`, лимиты хода `dragBounded ±X/±Y`), `cursor-follow`, `hover3DTilt`.
- **Цепочки действий (`steps`)**: задержка `delay`, таргетинг любого слоя (`targetLayerId`), `transform` (`ΔX/ΔY ±1.5`, `Scale X/Y 0.05..12x`, `ΔRot`, точное целевое скругление `targetCornerRadius`, смена цвета `changeColor`, `ΔBlur`, `ΔRefraction`, `ΔGlow`), `show`, `hide`, `toggle-visibility`, `play-range` (отдельная анимация на каждую кнопку), `toggle-play`, `open-url`.
- **ScrollTrigger** — скролл страницы плавно крутит таймлайн (Apple-лендинг).
- **Экспорт**:
  - `PNG` (полное разрешение)
  - `MP4` (настоящий H.264 через WebCodecs `VideoEncoder` + `mp4-muxer`, покадрово без лагов)
  - `index.html` (автономный интерактивный сайт)
  - `LiquidScene.tsx` (React / Next.js `'use client'` компонент)
  - `ZIP` архив (`index.html`, `LiquidScene.tsx`, `project.liquid.json`, `README.md`)
- **Проекты**: автосохранение в `localStorage` (`liquid_studio_v4_autosave`) + экспорт/импорт `.liquid.json`.
- **16 Google Fonts** (включая кириллицу) + захват и подсветка объектов за пределами холста.

---

## Что реализовано в v5 (Pro Studio Upgrade)
- **Экраны / Artboards + Magic Move (`pages`, `activePageId`, `switch-page`)**: панель экранов поверх холста (`Экран 1`, `+ Экран`, удаление), автоматическое сохранение снимков (`PageLayerSnapshot`) при переключении, плавный физический Magic Move морфинг всех слоёв по действию `switch-page` в тесте сайта и в экспортируемом `index.html`.
- **Clipping Masks (`material: 'media-mask'`)**: фото или видео (`maskMediaType`, `maskMediaSrc`) проигрывается внутри любой SDF-фигуры и внутри сросшихся метаболов (`uMaskMediaTex` в GLSL + `seekVideosExact` для покадрового MP4).
- **Аудио в MP4 (AAC Audio Muxing)**: `exportSceneMP4` кодирует загруженный `AudioBuffer` через WebCodecs `AudioEncoder` (`mp4a.40.2`) и вшивает аудиодорожку в `mp4-muxer` (с безопасным фоллбэком на video-only при отсутствии кодека).
- **Камера сцены (`camera: CameraState`)**: Zoom (`0.3..3x`), Pan X/Y, Rotation, Handheld Shake и **Bass Audio Shake** (тряска камеры под бит загруженного трека), работает в редакторе, MP4 и экспортируемом сайте.
- **Motion Blur (`post.motionBlur: 0..100`)**: 4-сэмпльное суб-кадровое временное накопление в `renderToCanvas` для киношного смаза быстрого движения.
- **Pen Tool / Свободная векторная фигура (`shapeKind: 'custom-poly'`)**: точный GLSL полигональный SDF (`sdCustomPoly`, 3..8 вершин + скругление), перетаскиваемые оранжевые вершины прямо на холсте (с учётом поворота и зума) и `+ Точка` / `− Точка` в инспекторе.
- **Редизайн интерфейса (Pro Studio UI)**: чистый плоский тёмно-графитовый UI (`#0c0d10` / `#141519` / `#1c1e24`, единый акцент `#3b82f6`, без «AI-слоп» градиентов), dot-grid фон холста, вкладки в правом инспекторе (`Дизайн | Анимация | Сайт` и `Фон & Эффекты | Камера`).

---

## Идеи для следующих версий (v6+ — конкуренция с видеомонтажом и релиз)
1. **Мультиклиповый монтаж и склейки (Razor Cut + Video Transitions)** — резка видео/аудио на таймлайне (`Ctrl+K`), стыки с WebGL-переходами (Whip Pan, Glitch, Liquid Dissolve, Zoom Blur).
2. **Speed Ramping (кривая скорости видео)** — замедление/ускорение ролика по кривой Безье (как в CapCut/After Effects для эдитов под бит).
3. **Adjustment Layers + Цветокоррекция (LUT / Lift-Gamma-Gain / Glow / Halation)** — корректирующий слой на таймлайне, влияющий на все слои ниже.
4. **Авто-субтитры и кинетическая типографика (Word-by-Word Pop / Karaoke)** — анимация текста по словам/буквам с привязкой к битам.
5. **Трекинг / Стабилизация и Null-объекты** — пустые контроллеры для сложных камерных связок и 2D-трекинг точки на видео.
6. **Аудиомикшер (несколько дорожек SFX + Voice + Music, Fade In/Out, огибающая громкости)**.
7. **Подготовка к релизу на GitHub** — `README.md` с GIF-демками, `LICENSE (MIT)`, деплой демо на GitHub Pages / Vercel.
