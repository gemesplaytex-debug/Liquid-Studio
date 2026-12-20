# Liquid Studio Project Schema (`.liquid.json`)

Спецификация формата файлов проектов **Liquid Studio** (`.liquid.json`). Файл представляет собой JSON-объект типа `SceneState`, который можно напрямую открыть в редакторе (`Файл → Открыть` или `Ctrl+K → Открыть проект`) или сгенерировать с помощью ИИ.

При загрузке файл проходит валидацию в [`src/engine/sceneValidation.ts`](src/engine/sceneValidation.ts): отсутствующие необязательные поля заполняются безопасными значениями по умолчанию, циклические `parentId` разрываются, а значения ограничиваются допустимыми диапазонами.

---

## 1. Корневой объект `SceneState`

| Поле | Тип | Обязательно | Диапазон / Значения | Описание |
|---|---|---|---|---|
| `name` | `string` | нет | любая строка | Название сцены / проекта (используется как дефолтный `<title>` при экспорте) |
| `width` | `number` | да | `64..7680` (целое) | Ширина холста в пикселях (например `1920`, `1080`, `1440`) |
| `height` | `number` | да | `64..4320` (целое) | Высота холста в пикселях (например `1080`, `1920`, `900`) |
| `duration` | `number` | да | `0.5..600` | Длительность таймлайна в секундах |
| `fps` | `number` | да | `12..240` (целое) | Кадров в секунду (`24`, `30`, `60`, `120`) |
| `background` | `SceneBackground` | да | объект | Настройки фона сцены |
| `camera` | `CameraState` | нет | объект | Параметры 2D-камеры и тряски (по умолчанию `zoom: 1`, всё остальное `0`) |
| `post` | `PostEffects` | нет | объект | Глобальные GPU пост-эффекты |
| `groups` | `LayerGroup[]` | нет | массив | Окна / группы слоёв в левой панели (может быть `[]`) |
| `layers` | `Layer[]` | **да** | массив объектов | Слои сцены (от дальних к ближним внутри своего `layerOrder`) |
| `pages` | `ScenePage[]` | нет | массив | Экраны / состояния для Magic Move и переходов страниц (если пусто — создаётся `page_1`) |
| `activePageId` | `string` | нет | `id` из `pages` | Активный экран при открытии |
| `siteConfig` | `SiteExportConfig` | нет | объект | Настройки экспорта в HTML / React / ZIP |

> **Ограничение WebGL2:** одновременно на кадре рендерится до **20 видимых `shape`-слоёв** (`MAX_SHAPES = 20`).

---

## 2. Фон — `SceneBackground`

| Поле | Тип | Значения / Диапазон | Описание |
|---|---|---|---|
| `kind` | `BackgroundKind` | `"mesh"` \| `"aurora"` \| `"plasma"` \| `"cyber-grid"` \| `"dots"` \| `"linear"` \| `"radial"` \| `"solid"` \| `"image"` \| `"video"` | Тип фона |
| `color1` | `string` | `#RRGGBB` | Базовый цвет фона |
| `color2` | `string` | `#RRGGBB` | Акцент 1 |
| `color3` | `string` | `#RRGGBB` | Акцент 2 |
| `angle` | `number` | `0..360` | Угол линейного градиента (для `kind: "linear"`) |
| `animated` | `boolean` | `true` / `false` | Включить живую анимацию процедурного фона |
| `speed` | `number` | `0.05..5` | Скорость анимации фона (`1` = стандарт) |
| `showGrid` | `boolean` | `true` / `false` | Тонкая координатная сетка поверх фона (подчёркивает преломление стекла) |
| `gridOpacity` | `number` | `0..1` | Прозрачность сетки (`0.05..0.12` оптимально) |
| `imageSrc` | `string?` | data URL или HTTPS URL | Изображение фона (для `kind: "image"`) |
| `videoSrc` | `string?` | blob/data/HTTPS URL | Видео фона (для `kind: "video"`) |

---

## 3. Камера — `CameraState`

| Поле | Тип | Диапазон | По умолчанию | Описание |
|---|---|---|---|---|
| `zoom` | `number` | `0.2..5` | `1` | Приближение камеры |
| `x` | `number` | `-2..2` | `0` | Сдвиг камеры по X (доля ширины холста) |
| `y` | `number` | `-2..2` | `0` | Сдвиг камеры по Y (доля высоты холста) |
| `rotation` | `number` | `-360..360` | `0` | Поворот камеры (градусы) |
| `shake` | `number` | `0..100` | `0` | Постоянная кинематографическая тряска камеры |
| `audioShake` | `number` | `0..100` | `0` | Тряска камеры в такт басу аудиодорожки |

---

## 4. Пост-эффекты — `PostEffects`

| Поле | Тип | Диапазон | По умолчанию | Описание |
|---|---|---|---|---|
| `grain` | `number` | `0..100` | `12` | Плёночный шум (Film Grain) |
| `vignette` | `number` | `0..100` | `30` | Виньетка по краям |
| `chromatic` | `number` | `0..100` | `10` | Хроматическая аберрация по краям |
| `motionBlur` | `number` | `0..100` | `0` | Sub-frame Motion Blur при движении |
| `bloom` | `number?` | `0..100` | `0` | Scene Glow (Bloom) — мягкое свечение ярких областей |
| `ripple` | `number?` | `0..100` | `0` | Концентрическая водная рябь от центра |
| `wave` | `number?` | `0..100` | `0` | Плавное синусоидальное волновое искажение сцены |

---

## 5. Группы (окна) — `LayerGroup`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `string` | Уникальный ID группы (напр. `"grp_hero"`) |
| `name` | `string` | Отображаемое имя группы |
| `color` | `string` | Цвет маркера (`#RRGGBB`) |
| `collapsed` | `boolean` | Свёрнута ли группа в левой панели |
| `visible` | `boolean` | Видимость всех слоёв внутри группы |

---

## 6. Слои — `Layer`

Каждый элемент массива `layers` наследует `BaseLayer` и различается по полю `type`:
`"shape"` | `"text"` | `"svg"` | `"image"` | `"video"`.

### 6.1. Общие поля — `BaseLayer`

| Поле | Тип | Диапазон / Значения | По умолчанию | Описание |
|---|---|---|---|---|
| `id` | `string` | уникальный | авто | Уникальный идентификатор слоя |
| `name` | `string` | строка | авто | Имя слоя в списке и таймлайне |
| `visible` | `boolean` | `true` / `false` | `true` | Видимость слоя |
| `locked` | `boolean` | `true` / `false` | `false` | Блокировка перетаскивания на холсте |
| `hiddenInitially` | `boolean?` | `true` / `false` | `false` | Скрыт на старте интерактивного сайта (до триггера `show`) |
| `groupId` | `string \| null?` | ID из `groups` или `null` | `null` | Привязка к группе/окну |
| `parentId` | `string \| null` | ID другого слоя или `null` | `null` | Родительский слой (наследует движение, масштаб, поворот; циклы запрещены) |
| `inTime` | `number` | `0..600` | `0` | Время появления слоя (сек) |
| `outTime` | `number \| null` | `0.05..600` или `null` | `null` | Время исчезновения слоя (`null` = до конца `duration`) |
| `enterAnim` | `EnterExitAnim` | `"none"` \| `"fade"` \| `"blur"` \| `"pop"` \| `"slide-up"` \| `"slide-down"` \| `"zoom-blur"` \| `"flip"` \| `"glitch"` | `"none"` | Анимация появления |
| `enterDuration` | `number` | `0.05..10` | `0.5` | Длительность входа (сек) |
| `enterEasing` | `EasingKind?` | `"linear"` \| `"easeInOut"` \| `"easeOutExpo"` \| `"easeOutBack"` \| `"spring"` | `"easeOutExpo"` (`"easeOutBack"` для `pop`) | Кривая входа |
| `exitAnim` | `EnterExitAnim` | см. `enterAnim` | `"none"` | Анимация исчезновения |
| `exitDuration` | `number` | `0.05..10` | `0.4` | Длительность выхода (сек) |
| `exitEasing` | `EasingKind?` | см. `enterEasing` | `"easeInOut"` | Кривая выхода |
| `x` | `number` | `-2..3` (`0..1` = холст) | `0.5` | Нормализованная координата X (`0.5` = центр) |
| `y` | `number` | `-2..3` (`0..1` = холст) | `0.5` | Нормализованная координата Y (`0.5` = центр) |
| `anchorX` | `number` | `0..1` | `0.5` | Точка опоры X (`0` лево, `0.5` центр, `1` право) |
| `anchorY` | `number` | `0..1` | `0.5` | Точка опоры Y (`0` верх, `0.5` центр, `1` низ) |
| `width` | `number` | `4..8000` | `280` | Ширина объекта в пикселях сцены |
| `height` | `number` | `4..8000` | `280` | Высота объекта в пикселях сцены |
| `rotation` | `number` | `-3600..3600` | `0` | Поворот в градусах |
| `tiltX` | `number?` | `-80..80` | `0` | Псевдо-3D наклон по оси X (градусы) |
| `tiltY` | `number?` | `-80..80` | `0` | Псевдо-3D наклон по оси Y (градусы) |
| `hover3DTilt` | `number?` | `0..45` | `0` | Интерактивный 3D-наклон к курсору мыши |
| `opacity` | `number` | `0..1` | `1` | Прозрачность слоя |
| `audioScale` | `number?` | `0..100` | `0` | Пульсация размера от баса (FFT) |
| `audioGlow` | `number?` | `0..100` | `0` | Вспышка свечения от баса |
| `audioRefraction` | `number?` | `0..100` | `0` | Усиление преломления стекла от баса |
| `keyframes` | `KeyframeMap` | объект `{}` | `{}` | Ключевые кадры анимации (раздел 7) |
| `interaction` | `LayerInteraction` | объект | `trigger: "none"` | Интерактивность для сайта (раздел 8) |

### 6.2. Фигура — `ShapeLayer` (`type: "shape"`)

| Поле | Тип | Допустимые значения / Диапазон | Описание |
|---|---|---|---|
| `type` | `"shape"` | `"shape"` | Тип слоя |
| `shapeKind` | `ShapeKind` | `"rect"` \| `"circle"` \| `"capsule"` \| `"polygon"` \| `"star"` \| `"squircle"` \| `"ring"` \| `"heart"` \| `"diamond"` \| `"blob"` \| `"custom-poly"` | Геометрия SDF-фигуры |
| `material` | `MaterialKind` | `"liquid-glass"` \| `"frosted"` \| `"gradient"` \| `"solid"` \| `"media-mask"` | Материал поверхности |
| `color1` | `string` | `#RRGGBB` | Основной цвет / тинт стекла |
| `color2` | `string` | `#RRGGBB` | Второй цвет градиента |
| `gradientAngle` | `number` | `0..360` | Угол градиента (градусы) |
| `cornerRadius` | `number` | `0..1000` | Скругление углов (px) |
| `sides` | `number` | `3..16` (целое) | Число сторон (`polygon`) или лучей (`star`) |
| `innerRatio` | `number` | `0.05..0.95` | Внутренний радиус (`star`, `ring`) или острота |
| `customPoints` | `[number, number][]?` | 3..8 точек, каждая `[-1.5..1.5, -1.5..1.5]` | Вершины для `shapeKind: "custom-poly"` (нормализованные к `halfW/halfH`) |
| `maskMediaType` | `"image" \| "video"?` | `"image"` \| `"video"` | Тип медиа для `material: "media-mask"` |
| `maskMediaSrc` | `string?` | data/HTTPS/blob URL | Источник фото или видео внутри фигуры/метабола |
| `blur` | `number` | `0..80` | Сила размытия фона под стеклом (px) |
| `refraction` | `number` | `0..100` | Сила преломления линзы (`liquid-glass`) |
| `chromatic` | `number` | `0..100` | Хроматическая RGB-дисперсия по краям стекла |
| `thickness` | `number` | `5..100` | Толщина фаски / линзы |
| `specular` | `number` | `0..100` | Интенсивность студийных бликов |
| `tintOpacity` | `number` | `0..1` | Плотность цветового оттенка стекла |
| `glow` | `number` | `0..100` | Внешнее свечение |
| `glowColor` | `string` | `#RRGGBB` | Цвет свечения |
| `strokeWidth` | `number` | `0..40` | Толщина обводки (px) |
| `strokeColor` | `string` | `#RRGGBB` | Цвет обводки |
| `mergeGroup` | `number` | `0..4` (целое) | Группа метаболов: `0` — отдельно; `1..4` — слипаются друг с другом (smooth-min) |
| `mergeStrength` | `number` | `0..300` | Вязкость/радиус слияния метаболов (px) |

### 6.3. Текст — `TextLayer` (`type: "text"`)

| Поле | Тип | Допустимые значения / Диапазон | Описание |
|---|---|---|---|
| `type` | `"text"` | `"text"` | Тип слоя |
| `text` | `string` | любая строка (поддерживает `\n`) | Текст слоя |
| `fontFamily` | `string` | см. список шрифтов ниже | Семейство шрифта (без кавычек, напр. `"Unbounded"`) |
| `fontSize` | `number` | `8..800` | Размер шрифта (px) |
| `fontWeight` | `number` | `100..900` (шаг 100) | Насыщенность шрифта |
| `letterSpacing` | `number` | `-40..100` | Межбуквенный интервал (px) |
| `color` | `string` | `#RRGGBB` | Цвет текста / тинта стекла |
| `material` | `TextMaterialKind` | `"solid"` \| `"liquid-glass"` \| `"frosted"` \| `"media-mask"` | Материал букв (`media-mask` = фото/видео внутри букв) |
| `maskMediaType` | `"image" \| "video"?` | `"image"` \| `"video"` | Тип медиа для `material: "media-mask"` |
| `maskMediaSrc` | `string?` | data/HTTPS/blob URL | Источник фото или видео внутри букв |
| `blur` | `number` | `0..80` | Размытие (px) |
| `refraction` | `number` | `0..100` | Преломление стеклянного текста |
| `chromatic` | `number` | `0..100` | RGB-дисперсия стеклянного текста |
| `specular` | `number` | `0..100` | Блики стеклянного текста |
| `tintOpacity` | `number` | `0..1` | Плотность оттенка стекла |
| `glow` | `number` | `0..100` | Свечение текста |
| `glowColor` | `string` | `#RRGGBB` | Цвет свечения |
| `layerOrder` | `"below" \| "above"` | `"below"` \| `"above"` | `"below"` — под стеклянными фигурами (преломляется ими), `"above"` — поверх |
| `align` | `"left" \| "center" \| "right"` | `"left"` \| `"center"` \| `"right"` | Выравнивание строк |

**Встроенные Google Fonts (`fontFamily`):**
- С кириллицей: `"Unbounded"`, `"Onest"`, `"Golos Text"`, `"Montserrat"`, `"Manrope"`, `"Inter"`, `"Russo One"`, `"Dela Gothic One"`, `"Rubik Mono One"`, `"Oswald"`, `"Playfair Display"`, `"JetBrains Mono"`, `"Press Start 2P"`.
- Латиница / display: `"Syne"`, `"Space Grotesk"`, `"Outfit"`, `"Plus Jakarta Sans"`, `"Bebas Neue"`.

### 6.4. SVG — `SvgLayer` (`type: "svg"`)

| Поле | Тип | Допустимые значения / Диапазон | Описание |
|---|---|---|---|
| `type` | `"svg"` | `"svg"` | Тип слоя |
| `svgDataUrl` | `string` | `data:image/svg+xml,...` (обязательно) | Data URL векторной иконки / логотипа |
| `material` | `"solid" \| "liquid-glass" \| "frosted"` | — | Режим рендера (обычный или жидкое стекло) |
| `color`, `blur`, `refraction`, `chromatic`, `specular`, `tintOpacity`, `glow`, `glowColor`, `layerOrder` | см. `TextLayer` | — | Оптические параметры и порядок слоя |

### 6.5. Изображение и Видео — `ImageLayer` / `VideoLayer`

| Поле | Тип | Допустимые значения / Диапазон | Описание |
|---|---|---|---|
| `type` | `"image"` \| `"video"` | — | Тип слоя |
| `src` | `string` | data/HTTPS/blob URL (обязательно) | Источник медиа |
| `cornerRadius` | `number` | `0..1000` | Скругление углов (px) |
| `blur` | `number` | `0..80` | Размытие (px) |
| `layerOrder` | `"below" \| "above"` | `"below"` \| `"above"` | Под стеклом или поверх стекла |
| `trimStart` | `number` (только `video`) | `0..3600` | Смещение старта видео (сек) |
| `playbackRate` | `number` (только `video`) | `0.1..8` | Скорость воспроизведения |
| `muted` | `boolean` (только `video`) | `true` / `false` | Без звука |
| `loop` | `boolean` (только `video`) | `true` / `false` | Зациклить видео |

---

## 7. Ключевые кадры — `KeyframeMap`

Словарь `Partial<Record<AnimatableProp, Keyframe[]>>`.

**Допустимые ключи (`AnimatableProp`):**
`"x"`, `"y"`, `"width"`, `"height"`, `"rotation"`, `"tiltX"`, `"tiltY"`, `"opacity"`, `"cornerRadius"`, `"blur"`, `"refraction"`, `"glow"`, `"mergeStrength"`.

**Элемент `Keyframe`:**

| Поле | Тип | Диапазон / Значения | Описание |
|---|---|---|---|
| `id` | `string` | уникальный | ID ключа |
| `time` | `number` | `0..600` | Время на таймлайне (сек) |
| `value` | `number` | `-10000..10000` | Значение свойства в этот момент |
| `easing` | `EasingKind` | `"linear"` \| `"easeInOut"` \| `"easeOutExpo"` \| `"easeOutBack"` \| `"spring"` \| `"custom"` | Интерполяция к следующему ключу |
| `bezier` | `[number, number, number, number]?` | `[x1, y1, x2, y2]` (`x` в `0..1`, `y` в `-2..2`) | Ручки кривой Безье (для `easing: "custom"`) |

---

## 8. Интерактивность сайта — `LayerInteraction`

| Поле | Тип | Значения | Описание |
|---|---|---|---|
| `trigger` | `InteractionTrigger` | `"none"` \| `"click"` \| `"hover"` \| `"drag"` \| `"cursor-follow"` | Событие активации |
| `dragAxis` | `DragAxis` | `"both"` \| `"x"` \| `"y"` | Разрешённая ось перетаскивания (для `drag`) |
| `dragSpringBack` | `boolean` | `true` / `false` | Возврат пружиной после отпускания |
| `dragBounded` | `boolean` | `true` / `false` | Ограничить ход перетаскивания |
| `dragLimitX` | `number` | `0.02..0.8` | Макс. смещение `±X` (доля ширины) |
| `dragLimitY` | `number` | `0.02..0.8` | Макс. смещение `±Y` (доля высоты) |
| `steps` | `InteractionStep[]` | массив | Цепочка действий (для `click` и `hover`) |

**Поля `InteractionStep`:**
- `id: string`, `targetLayerId: string` (`"self"` или ID любого слоя), `delay: number` (`0..60` сек)
- `action: "transform" | "show" | "hide" | "toggle-visibility" | "switch-page" | "toggle-play" | "play-range" | "open-url"`
- Для `transform`: `deltaX`, `deltaY`, `deltaScale`, `deltaScaleX`, `deltaScaleY`, `deltaRotation`, `targetOpacity`, `changeColor`, `targetColor`, `changeCornerRadius`, `targetCornerRadius`, `deltaBlur`, `deltaRefraction`, `deltaGlow`, `deltaCornerRadius`
- Для `switch-page`: `targetPageId`, `pageTransition?`, `pageTransitionDuration?`
- Для `play-range`: `fromTime`, `toTime`
- Для `open-url`: `url`

---

## 9. Экраны (Pages / Magic Move) — `ScenePage`

| Поле | Тип | Значения | Описание |
|---|---|---|---|
| `id` | `string` | уникальный | ID экрана (напр. `"page_1"`) |
| `name` | `string` | строка | Название экрана |
| `transitionKind` | `PageTransitionKind?` | `"magic-move"` \| `"fade"` \| `"slide-left"` \| `"zoom"` \| `"instant"` | Тип перехода на экран |
| `transitionDuration` | `number?` | `0.1..3` (по умолчанию `0.55`) | Длительность перехода (сек) |
| `snapshots` | `Record<string, PageLayerSnapshot>` | словарь по `layer.id` | Состояние слоёв на экране (`x`, `y`, `width`, `height`, `rotation`, `tiltX`, `tiltY`, `opacity`, `visible`, `cornerRadius?`) |

---

## 10. Настройки HTML-экспорта — `SiteExportConfig`

| Поле | Тип | По умолчанию | Описание |
|---|---|---|---|
| `title` | `string` | `"Liquid Studio Site"` | `<title>` страницы |
| `description` | `string` | строка | `<meta name="description">` |
| `fitMode` | `"cover" \| "contain"` | `"cover"` | Подгонка холста под экран: заполнить полностью (`cover`) или вписать целиком (`contain`) |
| `autoPlayTimeline` | `boolean` | `true` | Автозапуск таймлайна при открытии (отключается при `scrollTrigger: true`) |
| `scrollTrigger` | `boolean` | `false` | Привязка времени таймлайна к вертикальному скроллу страницы |
| `scrollHeightVh` | `number` | `400` | Высота скроллируемого документа в `vh` (`200..1000`) |
| `showScrollProgress` | `boolean` | `true` | Верхняя полоса прогресса скролла |
| `showWatermarkBadge` | `boolean` | `false` | Служебный флаг бейджа |
| `accessibleTextOverlay` | `boolean?` | `true` | Дублировать текстовые слои семантическим HTML-слоем (`<h1>`/`<h2>`/`<p>`) для SEO-индексации и выделения текста мышкой |

---

## 11. Правила генерации сцен для ИИ

1. **Координаты `x` и `y` нормализованы (`0..1`)**, а `width`, `height`, `cornerRadius`, `fontSize`, `blur` задаются **в пикселях** относительно `scene.width × scene.height`.
2. Чтобы стеклянные фигуры (`material: "liquid-glass"`) красиво преломляли заголовок, ставьте тексту `layerOrder: "below"`, а фигурам — `mergeGroup: 1` и `mergeStrength: 65..110`.
3. Для читаемого стеклянного текста используйте жирные кириллические шрифты (`"Unbounded"`, `"Onest"`, `"Golos Text"` с `fontWeight: 700..900`).
4. При `scrollTrigger: true` задавайте `autoPlayTimeline: false` и анимируйте слои через `keyframes` от `0` до `duration`.
5. Не создавайте циклические `parentId`; каждый `id` слоя, ключа и группы должен быть уникальным.

---

## 12. Полный рабочий пример `.liquid.json`

Этот файл можно сохранить как `example.liquid.json` и сразу открыть в Liquid Studio:

```json
{
  "name": "AI Glass Hero",
  "width": 1920,
  "height": 1080,
  "duration": 6,
  "fps": 60,
  "background": {
    "kind": "mesh",
    "color1": "#080b16",
    "color2": "#2563eb",
    "color3": "#db2777",
    "angle": 135,
    "animated": true,
    "speed": 1,
    "showGrid": true,
    "gridOpacity": 0.08
  },
  "camera": {
    "zoom": 1,
    "x": 0,
    "y": 0,
    "rotation": 0,
    "shake": 0,
    "audioShake": 0
  },
  "post": {
    "grain": 10,
    "vignette": 28,
    "chromatic": 8,
    "motionBlur": 0,
    "bloom": 25,
    "ripple": 0,
    "wave": 0
  },
  "groups": [
    {
      "id": "grp_main",
      "name": "Hero Секция",
      "color": "#6366f1",
      "collapsed": false,
      "visible": true
    }
  ],
  "layers": [
    {
      "id": "txt_title",
      "type": "text",
      "name": "Заголовок",
      "visible": true,
      "locked": false,
      "groupId": "grp_main",
      "parentId": null,
      "inTime": 0,
      "outTime": null,
      "enterAnim": "blur",
      "enterDuration": 0.7,
      "enterEasing": "easeOutExpo",
      "exitAnim": "none",
      "exitDuration": 0.4,
      "x": 0.5,
      "y": 0.48,
      "anchorX": 0.5,
      "anchorY": 0.5,
      "width": 1200,
      "height": 220,
      "rotation": 0,
      "opacity": 1,
      "text": "ЖИДКОЕ СТЕКЛО",
      "fontFamily": "Unbounded",
      "fontSize": 118,
      "fontWeight": 900,
      "letterSpacing": -2,
      "color": "#f8fafc",
      "material": "solid",
      "blur": 0,
      "refraction": 65,
      "chromatic": 45,
      "specular": 90,
      "tintOpacity": 0.14,
      "glow": 12,
      "glowColor": "#38bdf8",
      "layerOrder": "below",
      "align": "center",
      "keyframes": {},
      "interaction": {
        "trigger": "none",
        "dragAxis": "both",
        "dragSpringBack": false,
        "dragBounded": false,
        "dragLimitX": 0.25,
        "dragLimitY": 0.25,
        "steps": []
      }
    },
    {
      "id": "txt_sub",
      "type": "text",
      "name": "Подзаголовок",
      "visible": true,
      "locked": false,
      "groupId": "grp_main",
      "parentId": null,
      "inTime": 0.4,
      "outTime": null,
      "enterAnim": "slide-up",
      "enterDuration": 0.6,
      "enterEasing": "easeOutExpo",
      "exitAnim": "none",
      "exitDuration": 0.4,
      "x": 0.5,
      "y": 0.64,
      "anchorX": 0.5,
      "anchorY": 0.5,
      "width": 960,
      "height": 80,
      "rotation": 0,
      "opacity": 0.88,
      "text": "Интерактивная сцена, сгенерированная по SCHEMA.md",
      "fontFamily": "Onest",
      "fontSize": 34,
      "fontWeight": 500,
      "letterSpacing": 0,
      "color": "#e2e8f0",
      "material": "solid",
      "blur": 0,
      "refraction": 0,
      "chromatic": 0,
      "specular": 0,
      "tintOpacity": 0,
      "glow": 0,
      "glowColor": "#38bdf8",
      "layerOrder": "above",
      "align": "center",
      "keyframes": {},
      "interaction": {
        "trigger": "none",
        "dragAxis": "both",
        "dragSpringBack": false,
        "dragBounded": false,
        "dragLimitX": 0.25,
        "dragLimitY": 0.25,
        "steps": []
      }
    },
    {
      "id": "shp_lens",
      "type": "shape",
      "name": "Стеклянная линза",
      "visible": true,
      "locked": false,
      "groupId": "grp_main",
      "parentId": null,
      "inTime": 0,
      "outTime": null,
      "enterAnim": "pop",
      "enterDuration": 0.7,
      "enterEasing": "easeOutBack",
      "exitAnim": "none",
      "exitDuration": 0.4,
      "x": 0.36,
      "y": 0.48,
      "anchorX": 0.5,
      "anchorY": 0.5,
      "width": 360,
      "height": 360,
      "rotation": 0,
      "hover3DTilt": 16,
      "opacity": 1,
      "shapeKind": "squircle",
      "material": "liquid-glass",
      "color1": "#a5f3fc",
      "color2": "#818cf8",
      "gradientAngle": 135,
      "cornerRadius": 88,
      "sides": 6,
      "innerRatio": 0.45,
      "blur": 12,
      "refraction": 76,
      "chromatic": 48,
      "thickness": 68,
      "specular": 92,
      "tintOpacity": 0.14,
      "glow": 16,
      "glowColor": "#38bdf8",
      "strokeWidth": 1.5,
      "strokeColor": "#ffffff",
      "mergeGroup": 1,
      "mergeStrength": 85,
      "keyframes": {
        "x": [
          { "id": "kf_1", "time": 0, "value": 0.34, "easing": "easeInOut" },
          { "id": "kf_2", "time": 3, "value": 0.66, "easing": "easeInOut" },
          { "id": "kf_3", "time": 6, "value": 0.34, "easing": "easeInOut" }
        ]
      },
      "interaction": {
        "trigger": "drag",
        "dragAxis": "both",
        "dragSpringBack": true,
        "dragBounded": false,
        "dragLimitX": 0.3,
        "dragLimitY": 0.3,
        "steps": []
      }
    }
  ],
  "pages": [
    {
      "id": "page_1",
      "name": "Экран 1",
      "transitionKind": "magic-move",
      "transitionDuration": 0.55,
      "snapshots": {}
    }
  ],
  "activePageId": "page_1",
  "siteConfig": {
    "title": "AI Glass Hero",
    "description": "Interactive Liquid Glass scene exported from Liquid Studio",
    "fitMode": "cover",
    "autoPlayTimeline": false,
    "scrollTrigger": true,
    "scrollHeightVh": 350,
    "showScrollProgress": true,
    "showWatermarkBadge": false,
    "accessibleTextOverlay": true
  }
}
```
