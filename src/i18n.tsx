import React, { createContext, useContext, useState } from 'react';

export type Lang = 'ru' | 'en';

const LANG_KEY = 'liquid_studio_lang';

export function detectInitialLang(): Lang {
  try {
    const params = new URLSearchParams(window.location.search);
    const qp = params.get('lang');
    if (qp === 'en' || qp === 'ru') return qp;
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'ru') return saved;
    const nav = (navigator.language || 'en').toLowerCase();
    if (/^(ru|uk|be|kk)/.test(nav)) return 'ru';
  } catch {
    // ignore
  }
  return 'en';
}

const DICT: Record<string, string> = {
  // Sliders & properties
  'Позиция X': 'Position X',
  'Позиция Y': 'Position Y',
  'Ширина': 'Width',
  'Высота': 'Height',
  'Поворот': 'Rotation',
  'Прозрачность': 'Opacity',
  'Скругление углов': 'Corner Radius',
  'Скругление': 'Corner Radius',
  'Вязкость слияния': 'Merge Viscosity',
  'Стороны / Лучи': 'Sides / Points',
  'Внутр. радиус': 'Inner Radius',
  'Размытие (Blur)': 'Blur',
  'Преломление (Refraction)': 'Refraction',
  'Дисперсия (Chromatic)': 'Chromatic Dispersion',
  'Толщина линзы': 'Lens Thickness',
  'Блики (Specular)': 'Specular Highlights',
  'Тонировка стекла': 'Glass Tint',
  'Угол градиента': 'Gradient Angle',
  'Свечение (Glow)': 'Glow',
  'Обводка': 'Stroke Width',
  'Размер шрифта': 'Font Size',
  'Межбуквенный': 'Letter Spacing',
  'Толщина стекла': 'Glass Thickness',
  'Появляется с': 'In Time',
  'Исчезает на': 'Out Time',
  'Длит. входа': 'Enter Duration',
  'Длит. выхода': 'Exit Duration',
  'Наклон X (Rotate X)': 'Tilt X (Rotate X)',
  'Наклон Y (Rotate Y)': 'Tilt Y (Rotate Y)',
  '3D Tilt к курсору (Hover)': 'Hover 3D Tilt',
  'Масштаб от баса': 'Bass Scale',
  'Свечение от баса': 'Bass Glow',
  'Преломление от баса': 'Bass Refraction',
  'Зерно (Film Grain)': 'Film Grain',
  'Виньетка': 'Vignette',
  'Хроматика краёв': 'Edge Chromatic',
  'Motion Blur (Смаз)': 'Motion Blur',
  'Скорость движения фона': 'Background Speed',
  'Скорость (Speed)': 'Playback Speed',
  'Старт видео (Trim)': 'Trim Start',
  'Зум (Zoom)': 'Zoom',
  'Сдвиг X (Pan X)': 'Pan X',
  'Сдвиг Y (Pan Y)': 'Pan Y',
  'Поворот (Roll)': 'Roll',
  'Тряска камеры (Shake)': 'Handheld Shake',
  'Тряска в бит (Audio Shake)': 'Bass Audio Shake',
  'Задержка (сек)': 'Delay (s)',
  'Сдвиг ΔX': 'Offset ΔX',
  'Сдвиг ΔY': 'Offset ΔY',
  'Растяж. X (Scale X)': 'Scale X',
  'Растяж. Y (Scale Y)': 'Scale Y',
  'Поворот ΔRot': 'Rotation ΔRot',
  'Целевая прозрачность': 'Target Opacity',
  'Скругление (Corner Radius)': 'Target Radius',
  'Δ Размытие (Blur)': 'Δ Blur',
  'Δ Преломление': 'Δ Refraction',
  'Δ Свечение (Glow)': 'Δ Glow',
  'Лимит по X (±)': 'X Limit (±)',
  'Лимит по Y (±)': 'Y Limit (±)',
  'Скорость': 'Speed',
  'Прозрачность сетки': 'Grid Opacity',
  'Motion Blur (Размытие движения)': 'Motion Blur',
  'Плёночный шум (Grain)': 'Film Grain',
  'Хроматическая аберрация': 'Chromatic Aberration',
  'Scene Glow (Bloom)': 'Scene Glow (Bloom)',
  'Ripple (Водная рябь)': 'Ripple Distortion',
  'Wave Distortion (Волна)': 'Wave Distortion',
  'Zoom (Приближение)': 'Zoom',
  'Панорама X': 'Pan X',
  'Панорама Y': 'Pan Y',
  'Поворот камеры': 'Camera Roll',
  'Тряска камеры (Handheld Shake)': 'Handheld Shake',
  'Удар камеры в бит басу (Audio Shake)': 'Bass Audio Shake',
  'Блюр': 'Blur',
  'Преломление': 'Refraction',
  'Свечение': 'Glow',
  'Слипание': 'Merge',
  'Дисперсия RGB': 'RGB Dispersion',
  'Блик края': 'Rim Specular',
  'Блик': 'Specular',
  'Тинт': 'Tint',
  'Толщина обводки': 'Stroke Width',
  'Размер': 'Font Size',
  'Интервал': 'Letter Spacing',
  'Старт (Trim)': 'Trim Start',
  '3D Наклон X': '3D Tilt X',
  '3D Наклон Y': '3D Tilt Y',
  '3D Hover к курсору': 'Hover 3D Tilt',
  'Длительность входа': 'Enter Duration',
  'Длительность выхода': 'Exit Duration',
  'Бас → Пульсация размера': 'Bass → Scale Pulse',
  'Бас → Вспышка Glow': 'Bass → Glow Flash',
  'Бас → Преломление': 'Bass → Refraction',
  'Лимит ±X': 'Limit ±X',
  'Лимит ±Y': 'Limit ±Y',
  'Δ Блюр': 'Δ Blur',
  'Лучи': 'Points',
  'Углы': 'Sides',
  'Толщина кольца': 'Ring Thickness',
  'Острота': 'Sharpness',
  'Ключ': 'Toggle Keyframe',
};

interface LangContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  toggleLang: () => void;
  t: (ru: string, en: string) => string;
  tr: (ru: string) => string;
}

const LangContext = createContext<LangContextValue>({
  lang: 'ru',
  setLang: () => {},
  toggleLang: () => {},
  t: (ru) => ru,
  tr: (ru) => ru,
});

export const LangProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(detectInitialLang);

  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // ignore
    }
  };

  const toggleLang = () => setLang(lang === 'ru' ? 'en' : 'ru');
  const t = (ru: string, en: string) => (lang === 'en' ? en : ru);
  const tr = (ru: string) => (lang === 'en' ? DICT[ru] ?? ru : ru);

  return (
    <LangContext.Provider value={{ lang, setLang, toggleLang, t, tr }}>
      {children}
    </LangContext.Provider>
  );
};

export const useLang = () => useContext(LangContext);
