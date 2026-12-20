import React, { useRef, useState } from 'react';
import {
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Clock,
  Diamond,
  Film,
  Folder,
  Image as ImageIcon,
  Link2,
  Music,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import {
  AnimatableProp,
  BackgroundKind,
  CameraState,
  createDefaultStep,
  DEFAULT_CAMERA,
  DragAxis,
  EasingKind,
  EnterExitAnim,
  FONT_OPTIONS,
  InteractionStep,
  InteractionTrigger,
  Layer,
  MaterialKind,
  PageTransitionKind,
  SceneState,
  ShapeKind,
  ShapeLayer,
  StepActionKind,
  SvgLayer,
  TextLayer,
  TextMaterialKind,
  VideoLayer,
} from '../types';
import { evaluateLayerAtTime } from '../engine/easing';
import { nextId } from '../engine/presets';
import { useLang } from '../i18n';

interface RightInspectorProps {
  scene: SceneState;
  selectedLayer: Layer | null;
  currentTime: number;
  onUpdateLayer: (id: string, patch: Partial<Layer>) => void;
  onToggleKeyframe: (layerId: string, prop: AnimatableProp, currentVal: number) => void;
  onUpdateBackground: (patch: Partial<SceneState['background']>) => void;
  onUpdateCamera: (patch: Partial<CameraState>) => void;
  onUpdatePost: (patch: Partial<SceneState['post']>) => void;
}

const SliderProp: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  kfActive?: boolean;
  onToggleKf?: () => void;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, unit = '', kfActive, onToggleKf, onChange }) => {
  const { tr } = useLang();
  const safeValue = typeof value === 'number' && Number.isFinite(value) ? value : min;
  return (
    <div className="prop-row">
      <div className="prop-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {onToggleKf && (
            <button
              className={`kf-btn ${kfActive ? 'active' : ''}`}
              onClick={onToggleKf}
              title={tr('Ключ')}
            >
              <Diamond size={10} fill={kfActive ? 'currentColor' : 'none'} />
            </button>
          )}
          <span className="prop-label">{tr(label)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <input
            type="number"
            className="prop-val"
            step={step}
            value={Number.isInteger(step) ? Math.round(safeValue) : +safeValue.toFixed(2)}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (Number.isFinite(parsed)) onChange(parsed);
            }}
            style={{
              width: 52,
              background: 'transparent',
              border: '1px solid transparent',
              borderRadius: 3,
              textAlign: 'right',
              padding: '1px 3px',
              outline: 'none',
            }}
            onFocus={(e) => (e.currentTarget.style.borderColor = 'var(--accent)')}
            onBlur={(e) => (e.currentTarget.style.borderColor = 'transparent')}
          />
          {unit && <span className="prop-label">{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, safeValue))}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
};

const CollapsibleSection: React.FC<{
  title: React.ReactNode;
  badge?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, badge, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="panel-section">
      <div
        className="section-title"
        style={{ cursor: 'pointer', marginBottom: open ? 8 : 0, userSelect: 'none' }}
        onClick={() => setOpen((o) => !o)}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          {title}
        </span>
        {badge && (
          <span
            style={{
              fontSize: 9,
              padding: '1px 5px',
              borderRadius: 3,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
              textTransform: 'none',
              letterSpacing: 0,
            }}
          >
            {badge}
          </span>
        )}
      </div>
      {open && children}
    </div>
  );
};

const ANCHOR_POINTS: Array<[number, number, string]> = [
  [0, 0, 'Верх-лево'],
  [0.5, 0, 'Верх-центр'],
  [1, 0, 'Верх-право'],
  [0, 0.5, 'Лево'],
  [0.5, 0.5, 'Центр'],
  [1, 0.5, 'Право'],
  [0, 1, 'Низ-лево'],
  [0.5, 1, 'Низ-центр'],
  [1, 1, 'Низ-право'],
];

const ANIM_OPTIONS: Array<{ value: EnterExitAnim; label: string }> = [
  { value: 'none', label: 'Без анимации' },
  { value: 'fade', label: 'Fade (Проявление)' },
  { value: 'blur', label: 'Blur-In (Из размытия)' },
  { value: 'pop', label: 'Pop (Пружинный зум)' },
  { value: 'slide-up', label: 'Slide Up (Снизу)' },
  { value: 'slide-down', label: 'Slide Down (Сверху)' },
  { value: 'zoom-blur', label: 'Zoom-Blur (Разлёт)' },
  { value: 'flip', label: '3D Flip (Разворот)' },
  { value: 'glitch', label: 'Glitch (Сбой)' },
];

export const RightInspector: React.FC<RightInspectorProps> = React.memo(({
  scene,
  selectedLayer,
  currentTime,
  onUpdateLayer,
  onToggleKeyframe,
  onUpdateBackground,
  onUpdateCamera,
  onUpdatePost,
}) => {
  const [layerTab, setLayerTab] = useState<'design' | 'motion' | 'site'>('design');
  const [sceneTab, setSceneTab] = useState<'bg' | 'camera'>('bg');
  const { lang, t } = useLang();
  const bgImgInput = useRef<HTMLInputElement>(null);
  const bgVidInput = useRef<HTMLInputElement>(null);
  const maskImgInput = useRef<HTMLInputElement>(null);
  const maskVidInput = useRef<HTMLInputElement>(null);
  const textMaskImgInput = useRef<HTMLInputElement>(null);
  const textMaskVidInput = useRef<HTMLInputElement>(null);

  // === SCENE INSPECTOR (Background + Post/Motion Blur + Camera) ===
  if (!selectedLayer) {
    const bg = scene.background;
    const post = scene.post;
    const cam = scene.camera ?? DEFAULT_CAMERA;

    return (
      <aside className="panel right-panel">
        <div className="inspector-tabs">
          <button
            className={`inspector-tab ${sceneTab === 'bg' ? 'active' : ''}`}
            onClick={() => setSceneTab('bg')}
          >
            {t('Фон & Эффекты', 'Scene & FX')}
          </button>
          <button
            className={`inspector-tab ${sceneTab === 'camera' ? 'active' : ''}`}
            onClick={() => setSceneTab('camera')}
          >
            {t('Камера', 'Camera')}
          </button>
        </div>

        {sceneTab === 'bg' ? (
          <>
            <div className="panel-section">
              <div className="section-title">
                <span>{t('Фон сцены', 'Background')}</span>
              </div>
              <div className="prop-row">
                <select
                  className="select"
                  value={bg.kind}
                  onChange={(e) => onUpdateBackground({ kind: e.target.value as BackgroundKind })}
                >
                  <option value="mesh">Mesh Gradient</option>
                  <option value="aurora">Aurora (Сияние)</option>
                  <option value="plasma">Plasma (Плазма)</option>
                  <option value="cyber-grid">Cyber Grid (3D Сетка)</option>
                  <option value="dots">Dots Matrix</option>
                  <option value="linear">Линейный градиент</option>
                  <option value="radial">Радиальный градиент</option>
                  <option value="solid">Однотонный цвет</option>
                  <option value="image">Своё фото</option>
                  <option value="video">Своё видео (MP4/WebM)</option>
                </select>
              </div>

              {bg.kind === 'image' ? (
                <div className="prop-row">
                  <button className="btn" onClick={() => bgImgInput.current?.click()} style={{ width: '100%' }}>
                    <Upload size={12} /> Загрузить фото
                  </button>
                  <input
                    ref={bgImgInput}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const r = new FileReader();
                      r.onload = () => {
                        if (typeof r.result === 'string') onUpdateBackground({ kind: 'image', imageSrc: r.result });
                      };
                      r.readAsDataURL(f);
                    }}
                  />
                </div>
              ) : bg.kind === 'video' ? (
                <div className="prop-row">
                  <button className="btn btn-accent-soft" onClick={() => bgVidInput.current?.click()} style={{ width: '100%' }}>
                    <Film size={12} /> Загрузить видео-фон
                  </button>
                  <input
                    ref={bgVidInput}
                    type="file"
                    accept="video/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      onUpdateBackground({ kind: 'video', videoSrc: URL.createObjectURL(f) });
                    }}
                  />
                </div>
              ) : (
                <div className="grid-2" style={{ marginBottom: 8 }}>
                  <div className="color-row">
                    <input
                      type="color"
                      className="color-swatch"
                      value={bg.color1}
                      onChange={(e) => onUpdateBackground({ color1: e.target.value })}
                    />
                    <span className="prop-label">База</span>
                  </div>
                  {bg.kind !== 'solid' && (
                    <>
                      <div className="color-row">
                        <input
                          type="color"
                          className="color-swatch"
                          value={bg.color2}
                          onChange={(e) => onUpdateBackground({ color2: e.target.value })}
                        />
                        <span className="prop-label">Акцент 1</span>
                      </div>
                      <div className="color-row">
                        <input
                          type="color"
                          className="color-swatch"
                          value={bg.color3}
                          onChange={(e) => onUpdateBackground({ color3: e.target.value })}
                        />
                        <span className="prop-label">Акцент 2</span>
                      </div>
                    </>
                  )}
                </div>
              )}

              {bg.kind !== 'solid' && bg.kind !== 'image' && bg.kind !== 'video' && (
                <>
                  <div className="prop-row">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={bg.animated}
                        onChange={(e) => onUpdateBackground({ animated: e.target.checked })}
                      />
                      <span className="prop-label">Живой анимированный фон</span>
                    </label>
                  </div>
                  {bg.animated && (
                    <SliderProp
                      label="Скорость"
                      value={bg.speed}
                      min={0.1}
                      max={3}
                      step={0.1}
                      unit="x"
                      onChange={(v) => onUpdateBackground({ speed: v })}
                    />
                  )}
                </>
              )}

              {bg.kind === 'linear' && (
                <SliderProp
                  label="Угол градиента"
                  value={bg.angle}
                  min={0}
                  max={360}
                  unit="°"
                  onChange={(v) => onUpdateBackground({ angle: v })}
                />
              )}

              <div className="prop-row" style={{ marginTop: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={bg.showGrid}
                    onChange={(e) => onUpdateBackground({ showGrid: e.target.checked })}
                  />
                  <span className="prop-label">Сетка фона (видна под стеклом)</span>
                </label>
              </div>
              {bg.showGrid && (
                <SliderProp
                  label="Прозрачность сетки"
                  value={bg.gridOpacity}
                  min={0.01}
                  max={0.35}
                  step={0.01}
                  onChange={(v) => onUpdateBackground({ gridOpacity: v })}
                />
              )}
            </div>

            <div className="panel-section">
              <div className="section-title">
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Sparkles size={11} /> {t('Пост-эффекты & Motion Blur', 'Post FX & Motion Blur')}
                </span>
              </div>
              <SliderProp
                label="Motion Blur (Размытие движения)"
                value={post.motionBlur ?? 0}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => onUpdatePost({ motionBlur: v })}
              />
              <SliderProp
                label="Плёночный шум (Grain)"
                value={post.grain}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => onUpdatePost({ grain: v })}
              />
              <SliderProp
                label="Виньетка"
                value={post.vignette}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => onUpdatePost({ vignette: v })}
              />
              <SliderProp
                label="Хроматическая аберрация"
                value={post.chromatic}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => onUpdatePost({ chromatic: v })}
              />
              <SliderProp
                label="Scene Glow (Bloom)"
                value={post.bloom ?? 0}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => onUpdatePost({ bloom: v })}
              />
              <SliderProp
                label="Ripple (Водная рябь)"
                value={post.ripple ?? 0}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => onUpdatePost({ ripple: v })}
              />
              <SliderProp
                label="Wave Distortion (Волна)"
                value={post.wave ?? 0}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => onUpdatePost({ wave: v })}
              />
            </div>
          </>
        ) : (
          <div className="panel-section">
            <div className="section-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Camera size={11} /> {t('Камера сцены', 'Scene Camera')}
              </span>
              <button
                className="btn btn-sm"
                onClick={() => onUpdateCamera({ ...DEFAULT_CAMERA })}
                title={t('Сбросить камеру', 'Reset camera')}
              >
                {t('Сброс', 'Reset')}
              </button>
            </div>
            <SliderProp
              label="Zoom (Приближение)"
              value={cam.zoom}
              min={0.35}
              max={3.0}
              step={0.02}
              unit="x"
              onChange={(v) => onUpdateCamera({ zoom: v })}
            />
            <SliderProp
              label="Панорама X"
              value={cam.x}
              min={-0.6}
              max={0.6}
              step={0.01}
              onChange={(v) => onUpdateCamera({ x: v })}
            />
            <SliderProp
              label="Панорама Y"
              value={cam.y}
              min={-0.6}
              max={0.6}
              step={0.01}
              onChange={(v) => onUpdateCamera({ y: v })}
            />
            <SliderProp
              label="Поворот камеры"
              value={cam.rotation}
              min={-45}
              max={45}
              unit="°"
              onChange={(v) => onUpdateCamera({ rotation: v })}
            />
            <SliderProp
              label="Тряска камеры (Handheld Shake)"
              value={cam.shake}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => onUpdateCamera({ shake: v })}
            />
            <SliderProp
              label="Удар камеры в бит басу (Audio Shake)"
              value={cam.audioShake}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => onUpdateCamera({ audioShake: v })}
            />
          </div>
        )}
      </aside>
    );
  }

  // === LAYER INSPECTOR (3 Clean Tabs: Design | Motion | Site) ===
  const ev = evaluateLayerAtTime(selectedLayer, currentTime, scene.duration, false);
  const hasKfAtNow = (prop: AnimatableProp) =>
    (selectedLayer.keyframes[prop] ?? []).some((k) => Math.abs(k.time - currentTime) < 0.05);
  const setNum = (prop: AnimatableProp, val: number) => {
    onUpdateLayer(selectedLayer.id, { [prop]: val } as Partial<Layer>);
  };

  const ia = selectedLayer.interaction;
  const patchInteraction = (p: Partial<Layer['interaction']>) => {
    onUpdateLayer(selectedLayer.id, { interaction: { ...ia, ...p } });
  };
  const updateStep = (stepId: string, patch: Partial<InteractionStep>) => {
    patchInteraction({
      steps: ia.steps.map((st) => (st.id === stepId ? { ...st, ...patch } : st)),
    });
  };
  const addStep = () => {
    const lastDelay = ia.steps.length ? ia.steps[ia.steps.length - 1].delay : 0;
    const ns = createDefaultStep(nextId('step'));
    ns.delay = +(lastDelay + 0.25).toFixed(2);
    patchInteraction({ steps: [...ia.steps, ns] });
  };
  const removeStep = (stepId: string) => {
    patchInteraction({ steps: ia.steps.filter((st) => st.id !== stepId) });
  };

  const otherLayers = scene.layers.filter((l) => l.id !== selectedLayer.id);

  return (
    <aside className="panel right-panel">
      {/* Clean 3-Tab Header */}
      <div className="inspector-tabs">
        <button
          className={`inspector-tab ${layerTab === 'design' ? 'active' : ''}`}
          onClick={() => setLayerTab('design')}
        >
          {t('Дизайн', 'Design')}
        </button>
        <button
          className={`inspector-tab ${layerTab === 'motion' ? 'active' : ''}`}
          onClick={() => setLayerTab('motion')}
        >
          {t('Анимация', 'Motion')}
        </button>
        <button
          className={`inspector-tab ${layerTab === 'site' ? 'active' : ''}`}
          onClick={() => setLayerTab('site')}
        >
          {t('Сайт', 'Site')}
        </button>
      </div>

      {/* Layer Name + Group */}
      <div className="panel-section">
        <div className="prop-row" style={{ marginBottom: scene.groups.length > 0 ? 7 : 0 }}>
          <input
            className="input"
            style={{ width: '100%', fontWeight: 500 }}
            value={selectedLayer.name}
            onChange={(e) => onUpdateLayer(selectedLayer.id, { name: e.target.value })}
          />
        </div>
        {scene.groups.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Folder size={12} color="var(--text-muted)" />
            <select
              className="select"
              style={{ flex: 1, height: 24, fontSize: 11 }}
              value={selectedLayer.groupId ?? ''}
              onChange={(e) => onUpdateLayer(selectedLayer.id, { groupId: e.target.value || null })}
            >
              <option value="">Без окна</option>
              {scene.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ==================== TAB 1: DESIGN ==================== */}
      {layerTab === 'design' && (
        <>
          {/* SHAPE CONTROLS (Essential open by default + 1-click Glass Presets + Advanced collapsed) */}
          {selectedLayer.type === 'shape' && (() => {
            const s = ev as ShapeLayer;
            const applyGlassPreset = (preset: 'liquid-glass' | 'frosted' | 'metaball') => {
              if (preset === 'liquid-glass') {
                onUpdateLayer(s.id, {
                  material: 'liquid-glass',
                  blur: 12,
                  refraction: 75,
                  chromatic: 48,
                  thickness: 68,
                  specular: 90,
                  tintOpacity: 0.14,
                  mergeGroup: 0,
                });
              } else if (preset === 'frosted') {
                onUpdateLayer(s.id, {
                  material: 'frosted',
                  blur: 24,
                  refraction: 0,
                  chromatic: 12,
                  specular: 65,
                  tintOpacity: 0.24,
                  mergeGroup: 0,
                });
              } else {
                onUpdateLayer(s.id, {
                  material: 'liquid-glass',
                  blur: 12,
                  refraction: 78,
                  chromatic: 46,
                  thickness: 70,
                  specular: 92,
                  tintOpacity: 0.14,
                  mergeGroup: 1,
                  mergeStrength: 95,
                });
              }
            };
            return (
              <>
                {/* 1-Click Glass Presets */}
                <div className="panel-section">
                  <div className="section-title">
                    <span>{t('Пресеты стекла', 'Glass Presets')}</span>
                  </div>
                  <div className="seg-control">
                    <button
                      className={`seg-btn ${s.material === 'liquid-glass' && s.mergeGroup === 0 ? 'active' : ''}`}
                      onClick={() => applyGlassPreset('liquid-glass')}
                    >
                      Liquid Glass
                    </button>
                    <button
                      className={`seg-btn ${s.material === 'frosted' ? 'active' : ''}`}
                      onClick={() => applyGlassPreset('frosted')}
                    >
                      Frosted
                    </button>
                    <button
                      className={`seg-btn ${s.mergeGroup > 0 ? 'active' : ''}`}
                      onClick={() => applyGlassPreset('metaball')}
                    >
                      Metaball
                    </button>
                  </div>
                </div>

                {/* Essential Controls (Open by default: Size, Shape, Material, Color, Refraction) */}
                <div className="panel-section">
                  <div className="section-title"><span>{t('Основные', 'Essentials')}</span></div>
                  <SliderProp label="Ширина" value={ev.width} min={20} max={1920} unit="px" kfActive={hasKfAtNow('width')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'width', ev.width)} onChange={(v) => setNum('width', v)} />
                  <SliderProp label="Высота" value={ev.height} min={20} max={1920} unit="px" kfActive={hasKfAtNow('height')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'height', ev.height)} onChange={(v) => setNum('height', v)} />

                  <div className="prop-row">
                    <select
                      className="select"
                      value={s.shapeKind}
                      onChange={(e) => {
                        const nk = e.target.value as ShapeKind;
                        onUpdateLayer(s.id, {
                          shapeKind: nk,
                          ...(nk === 'custom-poly' && !s.customPoints
                            ? { customPoints: [[-0.75, -0.65], [0.2, -0.9], [0.85, -0.2], [0.55, 0.8], [-0.7, 0.6]] }
                            : {}),
                        });
                      }}
                    >
                      <option value="rect">{t('Прямоугольник', 'Rectangle')}</option>
                      <option value="squircle">Squircle (Apple)</option>
                      <option value="circle">{t('Круг / Эллипс', 'Circle / Ellipse')}</option>
                      <option value="capsule">{t('Капсула', 'Capsule')}</option>
                      <option value="polygon">{t('Полигон', 'Polygon')}</option>
                      <option value="star">{t('Звезда', 'Star')}</option>
                      <option value="ring">{t('Кольцо', 'Ring')}</option>
                      <option value="heart">{t('Сердце', 'Heart')}</option>
                      <option value="diamond">{t('Искра / Ромб', 'Sparkle / Diamond')}</option>
                      <option value="blob">{t('Живой Блоб', 'Animated Blob')}</option>
                      <option value="custom-poly">{t('Свободная форма (Pen)', 'Custom Polygon (Pen)')}</option>
                    </select>
                  </div>

                  {s.shapeKind === 'custom-poly' && (
                    <div style={{ display: 'flex', gap: 5, marginBottom: 8 }}>
                      <button
                        className="btn btn-sm btn-accent-soft"
                        style={{ flex: 1 }}
                        disabled={(s.customPoints?.length ?? 0) >= 8}
                        onClick={() => {
                          const cur = s.customPoints ?? [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]];
                          const a = cur[cur.length - 1];
                          const b = cur[0];
                          onUpdateLayer(s.id, {
                            customPoints: [...cur, [+((a[0] + b[0]) * 0.5).toFixed(2), +((a[1] + b[1]) * 0.5).toFixed(2)]],
                          });
                        }}
                      >
                        <Plus size={11} /> {t('Точка', 'Point')} ({s.customPoints?.length ?? 5}/8)
                      </button>
                      <button
                        className="btn btn-sm"
                        disabled={(s.customPoints?.length ?? 0) <= 3}
                        onClick={() => {
                          const cur = s.customPoints ?? [];
                          if (cur.length > 3) onUpdateLayer(s.id, { customPoints: cur.slice(0, -1) });
                        }}
                      >
                        − {t('Точка', 'Point')}
                      </button>
                    </div>
                  )}

                  <div className="prop-row">
                    <select
                      className="select"
                      value={s.material}
                      onChange={(e) => onUpdateLayer(s.id, { material: e.target.value as MaterialKind })}
                    >
                      <option value="liquid-glass">{t('Жидкое стекло (Liquid Glass)', 'Liquid Glass')}</option>
                      <option value="frosted">{t('Матовый блюр (Frosted)', 'Frosted Glass')}</option>
                      <option value="gradient">{t('Градиент', 'Gradient')}</option>
                      <option value="solid">{t('Однотонный цвет', 'Solid Fill')}</option>
                      <option value="media-mask">{t('Маска: Фото / Видео внутри фигуры!', 'Clipping Mask (Image / Video)')}</option>
                    </select>
                  </div>

                  {s.material === 'media-mask' && (
                    <div className="grid-2" style={{ marginBottom: 8 }}>
                      <button className="btn btn-sm" onClick={() => maskImgInput.current?.click()}>
                        <ImageIcon size={11} /> {t('Фото внутрь', 'Mask Image')}
                      </button>
                      <button className="btn btn-sm btn-accent-soft" onClick={() => maskVidInput.current?.click()}>
                        <Film size={11} /> {t('Видео внутрь', 'Mask Video')}
                      </button>
                      <input
                        ref={maskImgInput}
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const r = new FileReader();
                          r.onload = () => {
                            if (typeof r.result === 'string') {
                              onUpdateLayer(s.id, { maskMediaType: 'image', maskMediaSrc: r.result });
                            }
                          };
                          r.readAsDataURL(f);
                          e.target.value = '';
                        }}
                      />
                      <input
                        ref={maskVidInput}
                        type="file"
                        accept="video/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          onUpdateLayer(s.id, { maskMediaType: 'video', maskMediaSrc: URL.createObjectURL(f) });
                          e.target.value = '';
                        }}
                      />
                    </div>
                  )}

                  {s.material !== 'media-mask' && (
                    <div className="grid-2" style={{ marginBottom: 8 }}>
                      <div className="color-row">
                        <input type="color" className="color-swatch" value={s.color1} onChange={(e) => onUpdateLayer(s.id, { color1: e.target.value })} />
                        <span className="prop-label">{s.material === 'gradient' ? t('Цвет 1', 'Color 1') : t('Цвет', 'Color')}</span>
                      </div>
                      {s.material === 'gradient' && (
                        <div className="color-row">
                          <input type="color" className="color-swatch" value={s.color2} onChange={(e) => onUpdateLayer(s.id, { color2: e.target.value })} />
                          <span className="prop-label">{t('Цвет 2', 'Color 2')}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {s.material === 'liquid-glass' && (
                    <SliderProp label="Преломление" value={s.refraction} min={0} max={100} unit="%" kfActive={hasKfAtNow('refraction')} onToggleKf={() => onToggleKeyframe(s.id, 'refraction', s.refraction)} onChange={(v) => setNum('refraction', v)} />
                  )}
                  {(s.material === 'liquid-glass' || s.material === 'frosted') && (
                    <SliderProp label="Блюр" value={s.blur} min={0} max={55} unit="px" kfActive={hasKfAtNow('blur')} onToggleKf={() => onToggleKeyframe(s.id, 'blur', s.blur)} onChange={(v) => setNum('blur', v)} />
                  )}
                  {s.shapeKind !== 'circle' && s.shapeKind !== 'ring' && s.shapeKind !== 'heart' && s.shapeKind !== 'blob' && (
                    <SliderProp label="Скругление углов" value={s.cornerRadius} min={0} max={400} unit="px" kfActive={hasKfAtNow('cornerRadius')} onToggleKf={() => onToggleKeyframe(s.id, 'cornerRadius', s.cornerRadius)} onChange={(v) => setNum('cornerRadius', v)} />
                  )}
                </div>

                {/* Advanced: Optics, Metaballs, Stroke & Glow (Collapsed by default!) */}
                <CollapsibleSection title={t('Оптика, Метаболы & Обводка', 'Optics, Metaballs & Stroke')} badge="Advanced" defaultOpen={false}>
                  {(s.shapeKind === 'polygon' || s.shapeKind === 'star') && (
                    <SliderProp label={s.shapeKind === 'star' ? 'Лучи' : 'Углы'} value={s.sides} min={3} max={12} onChange={(v) => onUpdateLayer(s.id, { sides: Math.round(v) })} />
                  )}
                  {(s.shapeKind === 'star' || s.shapeKind === 'ring') && (
                    <SliderProp label={s.shapeKind === 'ring' ? 'Толщина кольца' : 'Острота'} value={s.innerRatio} min={0.1} max={0.85} step={0.01} onChange={(v) => onUpdateLayer(s.id, { innerRatio: v })} />
                  )}
                  <div className="prop-row" style={{ marginTop: 2 }}>
                    <span className="prop-label">{t('Группа слипания (Metaballs)', 'Merge Group (Metaballs)')}</span>
                    <div className="seg-control">
                      {[0, 1, 2, 3, 4].map((g) => (
                        <button key={g} className={`seg-btn ${s.mergeGroup === g ? 'active' : ''}`} onClick={() => onUpdateLayer(s.id, { mergeGroup: g })}>
                          {g === 0 ? t('Выкл', 'Off') : `G${g}`}
                        </button>
                      ))}
                    </div>
                  </div>
                  {s.mergeGroup > 0 && (
                    <SliderProp label="Вязкость слияния" value={s.mergeStrength} min={0} max={180} unit="px" kfActive={hasKfAtNow('mergeStrength')} onToggleKf={() => onToggleKeyframe(s.id, 'mergeStrength', s.mergeStrength)} onChange={(v) => setNum('mergeStrength', v)} />
                  )}
                  {s.material === 'liquid-glass' && (
                    <>
                      <SliderProp label="Толщина линзы" value={s.thickness} min={10} max={100} unit="%" onChange={(v) => onUpdateLayer(s.id, { thickness: v })} />
                      <SliderProp label="Дисперсия RGB" value={s.chromatic} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(s.id, { chromatic: v })} />
                    </>
                  )}
                  {(s.material === 'liquid-glass' || s.material === 'frosted') && (
                    <>
                      <SliderProp label="Блик края" value={s.specular} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(s.id, { specular: v })} />
                      <SliderProp label="Тинт" value={s.tintOpacity} min={0} max={0.8} step={0.02} onChange={(v) => onUpdateLayer(s.id, { tintOpacity: v })} />
                    </>
                  )}
                  {s.material === 'gradient' && (
                    <SliderProp label="Угол градиента" value={s.gradientAngle} min={0} max={360} unit="°" onChange={(v) => onUpdateLayer(s.id, { gradientAngle: v })} />
                  )}
                  <SliderProp label="Свечение (Glow)" value={s.glow} min={0} max={100} unit="%" kfActive={hasKfAtNow('glow')} onToggleKf={() => onToggleKeyframe(s.id, 'glow', s.glow)} onChange={(v) => setNum('glow', v)} />
                  <div className="grid-2" style={{ marginBottom: 6 }}>
                    <div className="color-row">
                      <input type="color" className="color-swatch" value={s.glowColor} onChange={(e) => onUpdateLayer(s.id, { glowColor: e.target.value })} />
                      <span className="prop-label">Glow</span>
                    </div>
                    <div className="color-row">
                      <input type="color" className="color-swatch" value={s.strokeColor} onChange={(e) => onUpdateLayer(s.id, { strokeColor: e.target.value })} />
                      <span className="prop-label">{t('Обводка', 'Stroke')}</span>
                    </div>
                  </div>
                  <SliderProp label="Толщина обводки" value={s.strokeWidth} min={0} max={16} step={0.5} unit="px" onChange={(v) => onUpdateLayer(s.id, { strokeWidth: v })} />
                </CollapsibleSection>
              </>
            );
          })()}

          {/* TEXT CONTROLS (with easy-to-find Photo/Video Text Media Mask!) */}
          {selectedLayer.type === 'text' && (() => {
            const txt = ev as TextLayer;
            return (
              <>
                <div className="panel-section">
                  <div className="section-title"><span>{t('Типографика', 'Typography')}</span></div>
                  <div className="prop-row">
                    <textarea className="textarea" value={txt.text} onChange={(e) => onUpdateLayer(txt.id, { text: e.target.value })} />
                  </div>
                  <div className="prop-row">
                    <div className="seg-control">
                      {([
                        ['solid', t('Цвет', 'Solid')],
                        ['liquid-glass', t('Стекло', 'Glass')],
                        ['frosted', t('Блюр', 'Blur')],
                        ['media-mask', t('Медиа', 'Media')],
                      ] as Array<[TextMaterialKind, string]>).map(([m, label]) => (
                        <button
                          key={m}
                          className={`seg-btn ${txt.material === m ? 'active' : ''}`}
                          onClick={() => onUpdateLayer(txt.id, { material: m })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Text Media Mask (Photo / Video inside letters) — front and center! */}
                  {txt.material === 'media-mask' && (
                    <div className="grid-2" style={{ marginBottom: 8 }}>
                      <button className="btn btn-sm" onClick={() => textMaskImgInput.current?.click()}>
                        <ImageIcon size={11} /> {t('Фото в буквы', 'Mask Image')}
                      </button>
                      <button className="btn btn-sm btn-accent-soft" onClick={() => textMaskVidInput.current?.click()}>
                        <Film size={11} /> {t('Видео в буквы', 'Mask Video')}
                      </button>
                      <input
                        ref={textMaskImgInput}
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const r = new FileReader();
                          r.onload = () => {
                            if (typeof r.result === 'string') {
                              onUpdateLayer(txt.id, { maskMediaType: 'image', maskMediaSrc: r.result });
                            }
                          };
                          r.readAsDataURL(f);
                          e.target.value = '';
                        }}
                      />
                      <input
                        ref={textMaskVidInput}
                        type="file"
                        accept="video/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          onUpdateLayer(txt.id, { maskMediaType: 'video', maskMediaSrc: URL.createObjectURL(f) });
                          e.target.value = '';
                        }}
                      />
                    </div>
                  )}

                  {(txt.material === 'solid' || txt.material === 'media-mask') && (
                    <div className="prop-row">
                      <div className="seg-control">
                        <button className={`seg-btn ${txt.layerOrder === 'below' ? 'active' : ''}`} onClick={() => onUpdateLayer(txt.id, { layerOrder: 'below' })}>{t('Под стеклом', 'Under Glass')}</button>
                        <button className={`seg-btn ${txt.layerOrder === 'above' ? 'active' : ''}`} onClick={() => onUpdateLayer(txt.id, { layerOrder: 'above' })}>{t('Поверх стекла', 'Above Glass')}</button>
                      </div>
                    </div>
                  )}

                  <div className="prop-row">
                    <select className="select" value={txt.fontFamily} onChange={(e) => onUpdateLayer(txt.id, { fontFamily: e.target.value })}>
                      {FONT_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                    </select>
                  </div>
                  <SliderProp label="Размер" value={txt.fontSize} min={12} max={420} unit="px" onChange={(v) => onUpdateLayer(txt.id, { fontSize: v })} />
                  {txt.material !== 'media-mask' && (
                    <div className="color-row" style={{ marginBottom: 8 }}>
                      <input type="color" className="color-swatch" value={txt.color} onChange={(e) => onUpdateLayer(txt.id, { color: e.target.value })} />
                      <span className="prop-label">{t('Цвет', 'Color')}</span>
                    </div>
                  )}
                  {txt.material === 'liquid-glass' && (
                    <SliderProp label="Преломление" value={txt.refraction} min={0} max={100} unit="%" kfActive={hasKfAtNow('refraction')} onToggleKf={() => onToggleKeyframe(txt.id, 'refraction', txt.refraction)} onChange={(v) => setNum('refraction', v)} />
                  )}
                  {(txt.material === 'liquid-glass' || txt.material === 'frosted') && (
                    <SliderProp label="Блюр" value={txt.blur} min={0} max={50} unit="px" kfActive={hasKfAtNow('blur')} onToggleKf={() => onToggleKeyframe(txt.id, 'blur', txt.blur)} onChange={(v) => setNum('blur', v)} />
                  )}
                </div>

                <CollapsibleSection title={t('Интервал, Блики & Glow', 'Spacing, Specular & Glow')} badge="Advanced" defaultOpen={false}>
                  <SliderProp label="Интервал" value={txt.letterSpacing} min={-20} max={40} unit="px" onChange={(v) => onUpdateLayer(txt.id, { letterSpacing: v })} />
                  {(txt.material === 'solid' || txt.material === 'media-mask') && (
                    <SliderProp label="Блюр" value={txt.blur} min={0} max={50} unit="px" kfActive={hasKfAtNow('blur')} onToggleKf={() => onToggleKeyframe(txt.id, 'blur', txt.blur)} onChange={(v) => setNum('blur', v)} />
                  )}
                  {(txt.material === 'liquid-glass' || txt.material === 'frosted') && (
                    <>
                      {txt.material === 'liquid-glass' && (
                        <SliderProp label="Дисперсия RGB" value={txt.chromatic} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(txt.id, { chromatic: v })} />
                      )}
                      <SliderProp label="Блик" value={txt.specular} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(txt.id, { specular: v })} />
                      <SliderProp label="Тинт" value={txt.tintOpacity} min={0} max={0.85} step={0.02} onChange={(v) => onUpdateLayer(txt.id, { tintOpacity: v })} />
                    </>
                  )}
                  <SliderProp label="Glow" value={txt.glow} min={0} max={60} unit="px" kfActive={hasKfAtNow('glow')} onToggleKf={() => onToggleKeyframe(txt.id, 'glow', txt.glow)} onChange={(v) => setNum('glow', v)} />
                  <div className="color-row">
                    <input type="color" className="color-swatch" value={txt.glowColor} onChange={(e) => onUpdateLayer(txt.id, { glowColor: e.target.value })} />
                    <span className="prop-label">Glow</span>
                  </div>
                </CollapsibleSection>
              </>
            );
          })()}

          {/* SVG CONTROLS */}
          {selectedLayer.type === 'svg' && (() => {
            const sv = ev as SvgLayer;
            return (
              <div className="panel-section">
                <div className="section-title"><span>SVG {t('Жидкое стекло', 'Liquid Glass')}</span></div>
                <div className="prop-row">
                  <div className="seg-control">
                    {([['liquid-glass', t('Стекло', 'Glass')], ['frosted', t('Блюр', 'Blur')], ['solid', t('Цвет', 'Solid')]] as Array<[TextMaterialKind, string]>).map(([m, label]) => (
                      <button key={m} className={`seg-btn ${sv.material === m ? 'active' : ''}`} onClick={() => onUpdateLayer(sv.id, { material: m })}>{label}</button>
                    ))}
                  </div>
                </div>
                <SliderProp label="Ширина" value={ev.width} min={20} max={1920} unit="px" kfActive={hasKfAtNow('width')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'width', ev.width)} onChange={(v) => setNum('width', v)} />
                <SliderProp label="Высота" value={ev.height} min={20} max={1920} unit="px" kfActive={hasKfAtNow('height')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'height', ev.height)} onChange={(v) => setNum('height', v)} />
                <SliderProp label="Блюр" value={sv.blur} min={0} max={50} unit="px" kfActive={hasKfAtNow('blur')} onToggleKf={() => onToggleKeyframe(sv.id, 'blur', sv.blur)} onChange={(v) => setNum('blur', v)} />
                {sv.material === 'liquid-glass' && (
                  <>
                    <SliderProp label="Преломление" value={sv.refraction} min={0} max={100} unit="%" onChange={(v) => setNum('refraction', v)} />
                    <SliderProp label="Дисперсия RGB" value={sv.chromatic} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(sv.id, { chromatic: v })} />
                  </>
                )}
                <SliderProp label="Блик" value={sv.specular} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(sv.id, { specular: v })} />
                <SliderProp label="Glow" value={sv.glow} min={0} max={60} unit="px" onChange={(v) => setNum('glow', v)} />
              </div>
            );
          })()}

          {/* IMAGE / VIDEO CONTROLS */}
          {(selectedLayer.type === 'image' || selectedLayer.type === 'video') && (
            <div className="panel-section">
              <div className="section-title"><span>{selectedLayer.type === 'video' ? t('Видео', 'Video') : t('Изображение', 'Image')}</span></div>
              <div className="prop-row">
                <div className="seg-control">
                  <button className={`seg-btn ${selectedLayer.layerOrder === 'below' ? 'active' : ''}`} onClick={() => onUpdateLayer(selectedLayer.id, { layerOrder: 'below' })}>{t('Под стеклом', 'Under Glass')}</button>
                  <button className={`seg-btn ${selectedLayer.layerOrder === 'above' ? 'active' : ''}`} onClick={() => onUpdateLayer(selectedLayer.id, { layerOrder: 'above' })}>{t('Поверх стекла', 'Above Glass')}</button>
                </div>
              </div>
              <SliderProp label="Ширина" value={ev.width} min={20} max={1920} unit="px" kfActive={hasKfAtNow('width')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'width', ev.width)} onChange={(v) => setNum('width', v)} />
              <SliderProp label="Высота" value={ev.height} min={20} max={1920} unit="px" kfActive={hasKfAtNow('height')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'height', ev.height)} onChange={(v) => setNum('height', v)} />
              <SliderProp label="Скругление" value={ev.type === 'image' || ev.type === 'video' ? ev.cornerRadius : 0} min={0} max={250} unit="px" onChange={(v) => setNum('cornerRadius', v)} />
              <SliderProp label="Блюр" value={ev.type === 'image' || ev.type === 'video' ? ev.blur : 0} min={0} max={40} unit="px" onChange={(v) => setNum('blur', v)} />
              {selectedLayer.type === 'video' && (() => {
                const v = selectedLayer as VideoLayer;
                return (
                  <>
                    <SliderProp label="Старт (Trim)" value={v.trimStart} min={0} max={120} step={0.1} unit="s" onChange={(val) => onUpdateLayer(v.id, { trimStart: val })} />
                    <SliderProp label="Скорость" value={v.playbackRate} min={0.25} max={3} step={0.05} unit="x" onChange={(val) => onUpdateLayer(v.id, { playbackRate: val })} />
                  </>
                );
              })()}
            </div>
          )}

          {/* Advanced: Position, Rotation, Opacity & Anchor (Collapsed by default!) */}
          <CollapsibleSection title={t('Позиция, Поворот & Якорь', 'Position, Rotation & Anchor')} badge="Advanced" defaultOpen={false}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="prop-label">{t('Якорная точка', 'Anchor Point')}</span>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 12px)',
                  gap: 2,
                  padding: 3,
                  background: 'var(--bg-root)',
                  borderRadius: 4,
                  border: '1px solid var(--border)',
                }}
              >
                {ANCHOR_POINTS.map(([ax, ay, title]) => {
                  const active =
                    Math.abs((selectedLayer.anchorX ?? 0.5) - ax) < 0.05 &&
                    Math.abs((selectedLayer.anchorY ?? 0.5) - ay) < 0.05;
                  return (
                    <button
                      key={title}
                      title={title}
                      onClick={() => onUpdateLayer(selectedLayer.id, { anchorX: ax, anchorY: ay })}
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 2,
                        border: 'none',
                        cursor: 'pointer',
                        background: active ? 'var(--accent)' : 'var(--bg-hover)',
                      }}
                    />
                  );
                })}
              </div>
            </div>
            <SliderProp label="Позиция X" value={ev.x} min={-0.3} max={1.3} step={0.005} kfActive={hasKfAtNow('x')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'x', ev.x)} onChange={(v) => setNum('x', v)} />
            <SliderProp label="Позиция Y" value={ev.y} min={-0.3} max={1.3} step={0.005} kfActive={hasKfAtNow('y')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'y', ev.y)} onChange={(v) => setNum('y', v)} />
            <SliderProp label="Поворот" value={ev.rotation} min={-360} max={360} unit="°" kfActive={hasKfAtNow('rotation')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'rotation', ev.rotation)} onChange={(v) => setNum('rotation', v)} />
            <SliderProp label="Прозрачность" value={ev.opacity} min={0} max={1} step={0.01} kfActive={hasKfAtNow('opacity')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'opacity', ev.opacity)} onChange={(v) => setNum('opacity', v)} />
          </CollapsibleSection>

          {/* Advanced: 3D Perspective Tilt (Collapsed by default!) */}
          <CollapsibleSection
            title={<span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Box size={11} /> {t('3D Перспектива', '3D Perspective')}</span>}
            badge="Advanced"
            defaultOpen={false}
          >
            <SliderProp label="3D Наклон X" value={ev.tiltX ?? 0} min={-45} max={45} unit="°" kfActive={hasKfAtNow('tiltX')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'tiltX', ev.tiltX ?? 0)} onChange={(v) => setNum('tiltX', v)} />
            <SliderProp label="3D Наклон Y" value={ev.tiltY ?? 0} min={-45} max={45} unit="°" kfActive={hasKfAtNow('tiltY')} onToggleKf={() => onToggleKeyframe(selectedLayer.id, 'tiltY', ev.tiltY ?? 0)} onChange={(v) => setNum('tiltY', v)} />
            <SliderProp label="3D Hover к курсору" value={selectedLayer.hover3DTilt ?? 0} min={0} max={35} unit="°" onChange={(v) => onUpdateLayer(selectedLayer.id, { hover3DTilt: v })} />
          </CollapsibleSection>
        </>
      )}

      {/* ==================== TAB 2: MOTION (IN/OUT + AUDIO) ==================== */}
      {layerTab === 'motion' && (
        <>
          <div className="panel-section">
            <div className="section-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Clock size={11} /> {t('Появление / Удаление', 'In / Out Transitions')}</span>
            </div>
            <div className="grid-2" style={{ marginBottom: 8 }}>
              <button className="btn btn-sm btn-accent-soft" onClick={() => onUpdateLayer(selectedLayer.id, { inTime: +currentTime.toFixed(2) })}>
                {t('In здесь', 'Set In')} ({currentTime.toFixed(1)}s)
              </button>
              <button className="btn btn-sm btn-danger" onClick={() => onUpdateLayer(selectedLayer.id, { outTime: Math.max(selectedLayer.inTime + 0.1, +currentTime.toFixed(2)) })}>
                {t('Out здесь', 'Set Out')} ({currentTime.toFixed(1)}s)
              </button>
            </div>
            <div className="grid-2" style={{ marginBottom: 8 }}>
              <div className="prop-row" style={{ marginBottom: 0 }}>
                <span className="prop-label">{t('Старт (сек)', 'Start (s)')}</span>
                <input type="number" className="input" style={{ width: '100%', fontFamily: 'var(--font-mono)' }} min={0} max={scene.duration} step={0.1} value={selectedLayer.inTime} onChange={(e) => onUpdateLayer(selectedLayer.id, { inTime: Math.max(0, parseFloat(e.target.value) || 0) })} />
              </div>
              <div className="prop-row" style={{ marginBottom: 0 }}>
                <span className="prop-label">{t('Конец (сек)', 'End (s)')}</span>
                <input type="number" className="input" style={{ width: '100%', fontFamily: 'var(--font-mono)' }} min={0} max={scene.duration} step={0.1} value={selectedLayer.outTime ?? scene.duration} onChange={(e) => { const v = Math.max(selectedLayer.inTime + 0.1, parseFloat(e.target.value) || scene.duration); onUpdateLayer(selectedLayer.id, { outTime: v >= scene.duration ? null : v }); }} />
              </div>
            </div>
            <div className="prop-row">
              <span className="prop-label">{t('Вход', 'Enter')}</span>
              <select className="select" value={selectedLayer.enterAnim} onChange={(e) => onUpdateLayer(selectedLayer.id, { enterAnim: e.target.value as EnterExitAnim })}>
                {ANIM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {selectedLayer.enterAnim !== 'none' && (
              <>
                <SliderProp label="Длительность входа" value={selectedLayer.enterDuration} min={0.1} max={2.5} step={0.05} unit="s" onChange={(v) => onUpdateLayer(selectedLayer.id, { enterDuration: v })} />
                <div className="prop-row">
                  <span className="prop-label">{t('Easing входа', 'Enter Easing')}</span>
                  <select
                    className="select"
                    value={selectedLayer.enterEasing ?? (selectedLayer.enterAnim === 'pop' ? 'easeOutBack' : 'easeOutExpo')}
                    onChange={(e) => onUpdateLayer(selectedLayer.id, { enterEasing: e.target.value as EasingKind })}
                  >
                    <option value="easeOutExpo">Ease Out Expo</option>
                    <option value="easeInOut">Ease In-Out</option>
                    <option value="easeOutBack">Back Out (Pop)</option>
                    <option value="spring">Spring</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>
              </>
            )}
            <div className="prop-row">
              <span className="prop-label">{t('Выход', 'Exit')}</span>
              <select className="select" value={selectedLayer.exitAnim} onChange={(e) => onUpdateLayer(selectedLayer.id, { exitAnim: e.target.value as EnterExitAnim })}>
                {ANIM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {selectedLayer.exitAnim !== 'none' && (
              <>
                <SliderProp label="Длительность выхода" value={selectedLayer.exitDuration} min={0.1} max={2.5} step={0.05} unit="s" onChange={(v) => onUpdateLayer(selectedLayer.id, { exitDuration: v })} />
                <div className="prop-row">
                  <span className="prop-label">{t('Easing выхода', 'Exit Easing')}</span>
                  <select
                    className="select"
                    value={selectedLayer.exitEasing ?? 'easeInOut'}
                    onChange={(e) => onUpdateLayer(selectedLayer.id, { exitEasing: e.target.value as EasingKind })}
                  >
                    <option value="easeInOut">Ease In-Out</option>
                    <option value="easeOutExpo">Ease Out Expo</option>
                    <option value="easeOutBack">Back Out</option>
                    <option value="spring">Spring</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>
              </>
            )}
          </div>

          <div className="panel-section">
            <div className="section-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Music size={11} /> {t('Аудиореактивность (FFT)', 'Audio Reactivity (FFT)')}</span>
            </div>
            <SliderProp label="Бас → Пульсация размера" value={selectedLayer.audioScale ?? 0} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(selectedLayer.id, { audioScale: v })} />
            <SliderProp label="Бас → Вспышка Glow" value={selectedLayer.audioGlow ?? 0} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(selectedLayer.id, { audioGlow: v })} />
            <SliderProp label="Бас → Преломление" value={selectedLayer.audioRefraction ?? 0} min={0} max={100} unit="%" onChange={(v) => onUpdateLayer(selectedLayer.id, { audioRefraction: v })} />
          </div>
        </>
      )}

      {/* ==================== TAB 3: SITE & INTERACTIONS ==================== */}
      {layerTab === 'site' && (
        <>
          <div className="panel-section">
            <div className="section-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Link2 size={11} /> {t('Привязка (Parent)', 'Parenting')}</span>
            </div>
            <div className="prop-row">
              <select className="select" value={selectedLayer.parentId ?? ''} onChange={(e) => onUpdateLayer(selectedLayer.id, { parentId: e.target.value || null })}>
                <option value="">{t('Не привязан (свободный)', 'None (Unparented)')}</option>
                {otherLayers.map((ol) => <option key={ol.id} value={ol.id}>{t('Привязан к:', 'Parent:')} {ol.name}</option>)}
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
              <input type="checkbox" checked={!!selectedLayer.hiddenInitially} onChange={(e) => onUpdateLayer(selectedLayer.id, { hiddenInitially: e.target.checked })} />
              <span className="prop-label">{t('Скрыт изначально (появится по кнопке)', 'Hidden initially (reveal via trigger)')}</span>
            </label>
          </div>

          <div className="panel-section">
            <div className="section-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Zap size={11} /> {t('Триггер & Цепочка', 'Trigger & Actions')}</span>
            </div>
            <div className="prop-row">
              <select className="select" value={ia.trigger} onChange={(e) => patchInteraction({ trigger: e.target.value as InteractionTrigger })}>
                <option value="none">{t('Нет', 'None')}</option>
                <option value="click">{t('По клику (onClick)', 'On Click')}</option>
                <option value="hover">{t('При наведении (onHover)', 'On Hover')}</option>
                <option value="drag">{t('Перетаскивать мышкой (Drag)', 'Draggable (Drag)')}</option>
                <option value="cursor-follow">{t('Магнит к курсору', 'Follow Cursor')}</option>
              </select>
            </div>

            {ia.trigger === 'drag' && (
              <>
                <div className="prop-row">
                  <span className="prop-label">Плоскость (Ось)</span>
                  <div className="seg-control">
                    {([['both', 'Свободно'], ['x', 'Только X'], ['y', 'Только Y']] as Array<[DragAxis, string]>).map(([ax, label]) => (
                      <button key={ax} className={`seg-btn ${ia.dragAxis === ax ? 'active' : ''}`} onClick={() => patchInteraction({ dragAxis: ax })}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="prop-row">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                    <input type="checkbox" checked={ia.dragSpringBack} onChange={(e) => patchInteraction({ dragSpringBack: e.target.checked })} />
                    <span className="prop-label">Возврат пружиной при отпускании</span>
                  </label>
                </div>
                <div className="prop-row">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                    <input type="checkbox" checked={!!ia.dragBounded} onChange={(e) => patchInteraction({ dragBounded: e.target.checked })} />
                    <span className="prop-label">Ограничить область хода</span>
                  </label>
                </div>
                {ia.dragBounded && (
                  <>
                    {ia.dragAxis !== 'y' && <SliderProp label="Лимит ±X" value={ia.dragLimitX ?? 0.25} min={0.02} max={0.8} step={0.01} onChange={(v) => patchInteraction({ dragLimitX: v })} />}
                    {ia.dragAxis !== 'x' && <SliderProp label="Лимит ±Y" value={ia.dragLimitY ?? 0.25} min={0.02} max={0.8} step={0.01} onChange={(v) => patchInteraction({ dragLimitY: v })} />}
                  </>
                )}
              </>
            )}

            {(ia.trigger === 'click' || ia.trigger === 'hover') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="prop-label" style={{ fontWeight: 600 }}>Шаги ({ia.steps.length})</span>
                  <button className="btn btn-sm btn-accent-soft" onClick={addStep}><Plus size={10} /> Шаг</button>
                </div>

                {ia.steps.map((st, idx) => (
                  <div key={st.id} style={{ padding: 8, borderRadius: 6, background: 'var(--bg-root)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--accent-bright)' }}>ШАГ #{idx + 1}</span>
                      <div style={{ display: 'flex', gap: 3 }}>
                        {st.action === 'transform' && (
                          <button className="icon-mini" title="Сброс" onClick={() => updateStep(st.id, { deltaX: 0, deltaY: 0, deltaScale: 1, deltaScaleX: 1, deltaScaleY: 1, deltaRotation: 0, targetOpacity: 1, changeColor: false, changeCornerRadius: false, deltaBlur: 0, deltaRefraction: 0, deltaGlow: 0, deltaCornerRadius: 0 })}>
                            <RotateCcw size={11} />
                          </button>
                        )}
                        {ia.steps.length > 1 && (
                          <button className="icon-mini" onClick={() => removeStep(st.id)}><Trash2 size={11} /></button>
                        )}
                      </div>
                    </div>

                    <div className="grid-2">
                      <div>
                        <span className="prop-label">Цель</span>
                        <select className="select" style={{ width: '100%', height: 23, fontSize: 10.5 }} value={st.targetLayerId} onChange={(e) => updateStep(st.id, { targetLayerId: e.target.value })}>
                          <option value="self">Этот объект</option>
                          {scene.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <span className="prop-label">Задержка (с)</span>
                        <input type="number" className="input" style={{ width: '100%', height: 23, fontSize: 10.5, fontFamily: 'var(--font-mono)' }} min={0} max={10} step={0.05} value={st.delay} onChange={(e) => updateStep(st.id, { delay: Math.max(0, parseFloat(e.target.value) || 0) })} />
                      </div>
                    </div>

                    <select className="select" style={{ height: 24, fontSize: 10.5 }} value={st.action} onChange={(e) => updateStep(st.id, { action: e.target.value as StepActionKind })}>
                      <option value="transform">Трансформ / Цвет / Стекло</option>
                      <option value="switch-page">Переключить экран (Magic Move!)</option>
                      <option value="show">Показать объект</option>
                      <option value="hide">Скрыть / Удалить объект</option>
                      <option value="toggle-visibility">Показать / Скрыть (Toggle)</option>
                      <option value="play-range">Отрезок таймлайна (От → До)</option>
                      <option value="toggle-play">Play / Pause</option>
                      <option value="open-url">Открыть URL</option>
                    </select>

                    {st.action === 'switch-page' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <select
                          className="select"
                          style={{ height: 24, fontSize: 10.5 }}
                          value={st.targetPageId ?? ''}
                          onChange={(e) => updateStep(st.id, { targetPageId: e.target.value })}
                        >
                          <option value="">{t('Выбери экран...', 'Select screen...')}</option>
                          {(scene.pages ?? []).map((pg) => (
                            <option key={pg.id} value={pg.id}>{pg.name}</option>
                          ))}
                        </select>
                        <div className="grid-2">
                          <select
                            className="select"
                            style={{ height: 23, fontSize: 10.5 }}
                            value={st.pageTransition ?? ''}
                            onChange={(e) =>
                              updateStep(st.id, {
                                pageTransition: (e.target.value || undefined) as PageTransitionKind | undefined,
                              })
                            }
                            title={t('Тип перехода экрана', 'Page transition type')}
                          >
                            <option value="">{t('Как у экрана', 'Page default')}</option>
                            <option value="magic-move">Magic Move</option>
                            <option value="fade">Fade</option>
                            <option value="slide-left">Slide</option>
                            <option value="zoom">Zoom</option>
                            <option value="instant">Instant</option>
                          </select>
                          <input
                            type="number"
                            className="input"
                            style={{ height: 23, fontSize: 10.5, fontFamily: 'var(--font-mono)' }}
                            min={0.1}
                            max={2.5}
                            step={0.05}
                            value={st.pageTransitionDuration ?? 0.55}
                            title={t('Длительность перехода (с)', 'Transition duration (s)')}
                            onChange={(e) =>
                              updateStep(st.id, {
                                pageTransitionDuration: Math.max(0.1, parseFloat(e.target.value) || 0.55),
                              })
                            }
                          />
                        </div>
                      </div>
                    )}

                    {st.action === 'open-url' && (
                      <input className="input" style={{ height: 24 }} placeholder="https://..." value={st.url} onChange={(e) => updateStep(st.id, { url: e.target.value })} />
                    )}

                    {st.action === 'play-range' && (
                      <div className="grid-2">
                        <input type="number" className="input" style={{ height: 23 }} min={0} max={scene.duration} step={0.1} value={st.fromTime} onChange={(e) => updateStep(st.id, { fromTime: Math.max(0, parseFloat(e.target.value) || 0) })} />
                        <input type="number" className="input" style={{ height: 23 }} min={0} max={scene.duration} step={0.1} value={st.toTime} onChange={(e) => updateStep(st.id, { toTime: Math.max(0.1, parseFloat(e.target.value) || 1) })} />
                      </div>
                    )}

                    {st.action === 'transform' && (
                      <>
                        <SliderProp label="ΔX" value={st.deltaX} min={-1.5} max={1.5} step={0.01} onChange={(v) => updateStep(st.id, { deltaX: v })} />
                        <SliderProp label="ΔY" value={st.deltaY} min={-1.5} max={1.5} step={0.01} onChange={(v) => updateStep(st.id, { deltaY: v })} />
                        <SliderProp label="Scale X" value={st.deltaScaleX ?? st.deltaScale ?? 1} min={0.05} max={12} step={0.05} unit="x" onChange={(v) => updateStep(st.id, { deltaScaleX: v })} />
                        <SliderProp label="Scale Y" value={st.deltaScaleY ?? st.deltaScale ?? 1} min={0.05} max={12} step={0.05} unit="x" onChange={(v) => updateStep(st.id, { deltaScaleY: v })} />
                        <SliderProp label="Поворот" value={st.deltaRotation} min={-180} max={180} unit="°" onChange={(v) => updateStep(st.id, { deltaRotation: v })} />
                        <SliderProp label="Прозрачность" value={st.targetOpacity} min={0} max={1} step={0.05} onChange={(v) => updateStep(st.id, { targetOpacity: v })} />

                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                          <input type="checkbox" checked={!!st.changeCornerRadius} onChange={(e) => updateStep(st.id, { changeCornerRadius: e.target.checked, targetCornerRadius: st.targetCornerRadius ?? 24 })} />
                          <span className="prop-label">Задать скругление</span>
                        </label>
                        {st.changeCornerRadius && (
                          <SliderProp label="Скругление" value={st.targetCornerRadius ?? 24} min={0} max={300} unit="px" onChange={(v) => updateStep(st.id, { targetCornerRadius: v })} />
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <input type="checkbox" checked={!!st.changeColor} onChange={(e) => updateStep(st.id, { changeColor: e.target.checked })} />
                            <span className="prop-label">Менять цвет</span>
                          </label>
                          {st.changeColor && (
                            <input type="color" className="color-swatch" style={{ width: 20, height: 20 }} value={st.targetColor || '#3b82f6'} onChange={(e) => updateStep(st.id, { targetColor: e.target.value })} />
                          )}
                        </div>
                        <SliderProp label="Δ Блюр" value={st.deltaBlur ?? 0} min={-40} max={50} unit="px" onChange={(v) => updateStep(st.id, { deltaBlur: v })} />
                        <SliderProp label="Δ Преломление" value={st.deltaRefraction ?? 0} min={-100} max={100} unit="%" onChange={(v) => updateStep(st.id, { deltaRefraction: v })} />
                        <SliderProp label="Δ Glow" value={st.deltaGlow ?? 0} min={-100} max={100} unit="%" onChange={(v) => updateStep(st.id, { deltaGlow: v })} />
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
});
