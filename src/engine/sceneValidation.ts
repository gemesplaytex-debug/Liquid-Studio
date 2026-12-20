import {
  createDefaultStep,
  DEFAULT_CAMERA,
  DEFAULT_INTERACTION,
  DEFAULT_SITE_CONFIG,
  Layer,
  PageLayerSnapshot,
  ScenePage,
  SceneState,
} from '../types';
import { nextId } from './presets';

export interface SceneValidationSuccess {
  ok: true;
  scene: SceneState;
  warnings: string[];
}

export interface SceneValidationFailure {
  ok: false;
  error: string;
}

export type SceneValidationResult = SceneValidationSuccess | SceneValidationFailure;

const VALID_LAYER_TYPES = new Set(['shape', 'text', 'image', 'video', 'svg']);
const VALID_BG_KINDS = new Set([
  'solid',
  'linear',
  'radial',
  'mesh',
  'aurora',
  'plasma',
  'cyber-grid',
  'dots',
  'image',
  'video',
]);

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function capturePageSnapshots(layers: Layer[]): Record<string, PageLayerSnapshot> {
  const snaps: Record<string, PageLayerSnapshot> = {};
  for (const l of layers) {
    snaps[l.id] = {
      x: l.x,
      y: l.y,
      width: l.width,
      height: l.height,
      rotation: l.rotation,
      tiltX: l.tiltX ?? 0,
      tiltY: l.tiltY ?? 0,
      opacity: l.opacity,
      visible: l.visible,
      ...(l.type === 'shape' || l.type === 'image' || l.type === 'video'
        ? { cornerRadius: l.cornerRadius }
        : {}),
    };
  }
  return snaps;
}

function sanitizeKeyframes(raw: unknown): Layer['keyframes'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Layer['keyframes'] = {};
  for (const [prop, track] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(track)) continue;
    const clean = track
      .filter((k): k is Record<string, unknown> => !!k && typeof k === 'object')
      .map((k) => ({
        id: str(k.id, nextId('kf')),
        time: num(k.time, 0, 0, 600),
        value: num(k.value, 0, -10000, 10000),
        easing: (['linear', 'easeInOut', 'easeOutExpo', 'easeOutBack', 'spring', 'custom'].includes(
          String(k.easing)
        )
          ? String(k.easing)
          : 'easeInOut') as 'linear' | 'easeInOut' | 'easeOutExpo' | 'easeOutBack' | 'spring' | 'custom',
        ...(Array.isArray(k.bezier) && k.bezier.length === 4
          ? {
              bezier: [
                num(k.bezier[0], 0.22, 0, 1),
                num(k.bezier[1], 1, -2, 2),
                num(k.bezier[2], 0.36, 0, 1),
                num(k.bezier[3], 1, -2, 2),
              ] as [number, number, number, number],
            }
          : {}),
      }))
      .sort((a, b) => a.time - b.time);
    if (clean.length > 0) {
      (out as Record<string, unknown>)[prop] = clean;
    }
  }
  return out;
}

function sanitizeInteraction(raw: unknown): Layer['interaction'] {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_INTERACTION, steps: [createDefaultStep(nextId('step'))] };
  }
  const r = raw as Record<string, unknown>;
  const rawSteps = Array.isArray(r.steps) ? r.steps : [];
  const steps = rawSteps
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .map((s) => {
      const def = createDefaultStep(str(s.id, nextId('step')));
      return {
        ...def,
        ...s,
        id: str(s.id, def.id),
        targetLayerId: str(s.targetLayerId, 'self'),
        delay: num(s.delay, 0, 0, 60),
        deltaX: num(s.deltaX, 0, -5, 5),
        deltaY: num(s.deltaY, 0, -5, 5),
        deltaScale: num(s.deltaScale, 1, 0.05, 20),
        deltaScaleX: num(s.deltaScaleX ?? s.deltaScale, 1, 0.05, 20),
        deltaScaleY: num(s.deltaScaleY ?? s.deltaScale, 1, 0.05, 20),
        deltaRotation: num(s.deltaRotation, 0, -3600, 3600),
        targetOpacity: num(s.targetOpacity, 1, 0, 1),
      };
    });
  return {
    ...DEFAULT_INTERACTION,
    ...(r as Partial<Layer['interaction']>),
    steps: steps.length > 0 ? steps : [createDefaultStep(nextId('step'))],
  };
}

function sanitizeLayer(raw: unknown, idx: number, warnings: string[]): Layer | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push(`Layer #${idx + 1} is not an object and was skipped.`);
    return null;
  }
  const r = raw as Record<string, unknown>;
  const type = String(r.type ?? '');
  if (!VALID_LAYER_TYPES.has(type)) {
    warnings.push(`Layer #${idx + 1} has unknown type "${type}" and was skipped.`);
    return null;
  }

  const base = {
    id: str(r.id, nextId(type)),
    name: str(r.name, `${type} ${idx + 1}`),
    visible: bool(r.visible, true),
    locked: bool(r.locked, false),
    hiddenInitially: bool(r.hiddenInitially, false),
    groupId: typeof r.groupId === 'string' ? r.groupId : null,
    parentId: typeof r.parentId === 'string' ? r.parentId : null,
    inTime: num(r.inTime, 0, 0, 600),
    outTime: typeof r.outTime === 'number' && Number.isFinite(r.outTime) ? num(r.outTime, 10, 0.05, 600) : null,
    enterAnim: (['none', 'fade', 'blur', 'pop', 'slide-up', 'slide-down', 'zoom-blur', 'flip', 'glitch'].includes(String(r.enterAnim))
      ? String(r.enterAnim)
      : 'none') as Layer['enterAnim'],
    enterDuration: num(r.enterDuration, 0.5, 0.05, 10),
    enterEasing: (['linear', 'easeInOut', 'easeOutExpo', 'easeOutBack', 'spring'].includes(String(r.enterEasing))
      ? String(r.enterEasing)
      : undefined) as Layer['enterEasing'],
    exitAnim: (['none', 'fade', 'blur', 'pop', 'slide-up', 'slide-down', 'zoom-blur', 'flip', 'glitch'].includes(String(r.exitAnim))
      ? String(r.exitAnim)
      : 'none') as Layer['exitAnim'],
    exitDuration: num(r.exitDuration, 0.4, 0.05, 10),
    exitEasing: (['linear', 'easeInOut', 'easeOutExpo', 'easeOutBack', 'spring'].includes(String(r.exitEasing))
      ? String(r.exitEasing)
      : undefined) as Layer['exitEasing'],
    x: num(r.x, 0.5, -2, 3),
    y: num(r.y, 0.5, -2, 3),
    anchorX: num(r.anchorX, 0.5, 0, 1),
    anchorY: num(r.anchorY, 0.5, 0, 1),
    width: num(r.width, 280, 4, 8000),
    height: num(r.height, 280, 4, 8000),
    rotation: num(r.rotation, 0, -3600, 3600),
    tiltX: num(r.tiltX, 0, -80, 80),
    tiltY: num(r.tiltY, 0, -80, 80),
    hover3DTilt: num(r.hover3DTilt, 0, 0, 45),
    opacity: num(r.opacity, 1, 0, 1),
    audioScale: num(r.audioScale, 0, 0, 100),
    audioGlow: num(r.audioGlow, 0, 0, 100),
    audioRefraction: num(r.audioRefraction, 0, 0, 100),
    keyframes: sanitizeKeyframes(r.keyframes),
    interaction: sanitizeInteraction(r.interaction),
  };

  if (type === 'shape') {
    const customPoints = Array.isArray(r.customPoints)
      ? (r.customPoints as unknown[])
          .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
          .slice(0, 8)
          .map((p): [number, number] => [num(p[0], 0, -1.5, 1.5), num(p[1], 0, -1.5, 1.5)])
      : undefined;
    return {
      ...base,
      type: 'shape',
      shapeKind: str(r.shapeKind, 'squircle') as Extract<Layer, { type: 'shape' }>['shapeKind'],
      cornerRadius: num(r.cornerRadius, 48, 0, 1000),
      sides: Math.round(num(r.sides, 6, 3, 16)),
      innerRatio: num(r.innerRatio, 0.45, 0.05, 0.95),
      customPoints: customPoints && customPoints.length >= 3 ? customPoints : undefined,
      material: str(r.material, 'liquid-glass') as Extract<Layer, { type: 'shape' }>['material'],
      maskMediaType: r.maskMediaType === 'video' ? 'video' : 'image',
      maskMediaSrc: typeof r.maskMediaSrc === 'string' ? r.maskMediaSrc : undefined,
      color1: str(r.color1, '#a5f3fc'),
      color2: str(r.color2, '#6366f1'),
      gradientAngle: num(r.gradientAngle, 135, 0, 360),
      blur: num(r.blur, 14, 0, 80),
      refraction: num(r.refraction, 72, 0, 100),
      chromatic: num(r.chromatic, 45, 0, 100),
      thickness: num(r.thickness, 65, 5, 100),
      specular: num(r.specular, 85, 0, 100),
      tintOpacity: num(r.tintOpacity, 0.14, 0, 1),
      glow: num(r.glow, 18, 0, 100),
      glowColor: str(r.glowColor, '#38bdf8'),
      strokeWidth: num(r.strokeWidth, 1.5, 0, 40),
      strokeColor: str(r.strokeColor, '#ffffff'),
      mergeGroup: Math.round(num(r.mergeGroup, 0, 0, 4)),
      mergeStrength: num(r.mergeStrength, 70, 0, 300),
    };
  }

  if (type === 'text') {
    return {
      ...base,
      type: 'text',
      text: str(r.text, 'LIQUID'),
      fontSize: num(r.fontSize, 120, 8, 800),
      fontWeight: Math.round(num(r.fontWeight, 700, 100, 900)),
      fontFamily: str(r.fontFamily, "'Space Grotesk', sans-serif"),
      letterSpacing: num(r.letterSpacing, 0, -40, 100),
      color: str(r.color, '#ffffff'),
      align: (['left', 'center', 'right'].includes(String(r.align)) ? String(r.align) : 'center') as 'left' | 'center' | 'right',
      material: (['solid', 'liquid-glass', 'frosted', 'media-mask'].includes(String(r.material)) ? String(r.material) : 'solid') as 'solid' | 'liquid-glass' | 'frosted' | 'media-mask',
      maskMediaType: r.maskMediaType === 'video' ? 'video' : 'image',
      maskMediaSrc: typeof r.maskMediaSrc === 'string' ? r.maskMediaSrc : undefined,
      blur: num(r.blur, 0, 0, 80),
      refraction: num(r.refraction, 68, 0, 100),
      chromatic: num(r.chromatic, 52, 0, 100),
      specular: num(r.specular, 95, 0, 100),
      tintOpacity: num(r.tintOpacity, 0.14, 0, 1),
      glow: num(r.glow, 0, 0, 100),
      glowColor: str(r.glowColor, '#38bdf8'),
      layerOrder: r.layerOrder === 'below' ? 'below' : 'above',
    };
  }

  if (type === 'svg') {
    if (typeof r.svgDataUrl !== 'string' || !r.svgDataUrl) {
      warnings.push(`SVG layer "${base.name}" has missing svgDataUrl and was skipped.`);
      return null;
    }
    return {
      ...base,
      type: 'svg',
      svgDataUrl: r.svgDataUrl,
      material: (['solid', 'liquid-glass', 'frosted'].includes(String(r.material)) ? String(r.material) : 'liquid-glass') as 'solid' | 'liquid-glass' | 'frosted',
      color: str(r.color, '#e0f2fe'),
      blur: num(r.blur, 8, 0, 80),
      refraction: num(r.refraction, 75, 0, 100),
      chromatic: num(r.chromatic, 58, 0, 100),
      specular: num(r.specular, 96, 0, 100),
      tintOpacity: num(r.tintOpacity, 0.16, 0, 1),
      glow: num(r.glow, 24, 0, 100),
      glowColor: str(r.glowColor, '#38bdf8'),
      layerOrder: r.layerOrder === 'below' ? 'below' : 'above',
    };
  }

  if (type === 'image') {
    if (typeof r.src !== 'string' || !r.src) {
      warnings.push(`Image layer "${base.name}" has missing src and was skipped.`);
      return null;
    }
    return {
      ...base,
      type: 'image',
      src: r.src,
      cornerRadius: num(r.cornerRadius, 24, 0, 1000),
      blur: num(r.blur, 0, 0, 80),
      layerOrder: r.layerOrder === 'below' ? 'below' : 'above',
    };
  }

  // video
  if (typeof r.src !== 'string' || !r.src) {
    warnings.push(`Video layer "${base.name}" has missing src and was skipped.`);
    return null;
  }
  return {
    ...base,
    type: 'video',
    src: r.src,
    cornerRadius: num(r.cornerRadius, 24, 0, 1000),
    blur: num(r.blur, 0, 0, 80),
    trimStart: num(r.trimStart, 0, 0, 3600),
    playbackRate: num(r.playbackRate, 1, 0.1, 8),
    loop: bool(r.loop, true),
    muted: bool(r.muted, true),
    layerOrder: r.layerOrder === 'below' ? 'below' : 'above',
  };
}

/**
 * Validates and safely upgrades any .liquid.json (v1..v5) or localStorage payload.
 * Never throws; returns structured { ok, scene, warnings } or { ok: false, error }.
 */
export function validateAndNormalizeScene(raw: unknown): SceneValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Файл проекта повреждён: ожидается JSON-объект сцены.' };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.layers)) {
    return { ok: false, error: 'Некорректный .liquid.json: отсутствует массив слоёв (layers).' };
  }

  const warnings: string[] = [];
  const rawGroups = Array.isArray(obj.groups) ? obj.groups : [];
  const groups = rawGroups
    .filter((g): g is Record<string, unknown> => !!g && typeof g === 'object')
    .map((g, i) => ({
      id: str(g.id, nextId('grp')),
      name: str(g.name, `Окно ${i + 1}`),
      color: str(g.color, '#3b82f6'),
      collapsed: bool(g.collapsed, false),
      visible: bool(g.visible, true),
    }));
  const groupIds = new Set(groups.map((g) => g.id));

  const layers: Layer[] = [];
  const seenIds = new Set<string>();
  obj.layers.forEach((entry, idx) => {
    const clean = sanitizeLayer(entry, idx, warnings);
    if (!clean) return;
    if (seenIds.has(clean.id)) {
      clean.id = nextId(clean.type);
    }
    seenIds.add(clean.id);
    if (clean.groupId && !groupIds.has(clean.groupId)) {
      clean.groupId = null;
    }
    layers.push(clean);
  });

  // Remove dangling parentId refs and break parent cycles
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  for (const l of layers) {
    if (!l.parentId) continue;
    if (l.parentId === l.id || !layerMap.has(l.parentId)) {
      l.parentId = null;
      continue;
    }
    const visited = new Set<string>([l.id]);
    let cur: Layer | undefined = layerMap.get(l.parentId);
    let hasCycle = false;
    while (cur && cur.parentId) {
      if (visited.has(cur.id)) {
        hasCycle = true;
        break;
      }
      visited.add(cur.id);
      cur = layerMap.get(cur.parentId);
    }
    if (hasCycle) {
      l.parentId = null;
      warnings.push(`Broken circular parent link on layer "${l.name}".`);
    }
  }

  const rawBg = (obj.background && typeof obj.background === 'object' ? obj.background : {}) as Record<string, unknown>;
  const bgKind = VALID_BG_KINDS.has(String(rawBg.kind)) ? (String(rawBg.kind) as SceneState['background']['kind']) : 'mesh';
  const background: SceneState['background'] = {
    kind: bgKind,
    color1: str(rawBg.color1, '#090b12'),
    color2: str(rawBg.color2, '#1d4ed8'),
    color3: str(rawBg.color3, '#be185d'),
    angle: num(rawBg.angle, 135, 0, 360),
    animated: bool(rawBg.animated, true),
    speed: num(rawBg.speed, 1, 0.05, 5),
    showGrid: bool(rawBg.showGrid, true),
    gridOpacity: num(rawBg.gridOpacity, 0.06, 0, 1),
    imageSrc: typeof rawBg.imageSrc === 'string' ? rawBg.imageSrc : undefined,
    videoSrc: typeof rawBg.videoSrc === 'string' ? rawBg.videoSrc : undefined,
  };

  const rawPost = (obj.post && typeof obj.post === 'object' ? obj.post : {}) as Record<string, unknown>;
  const rawCam = (obj.camera && typeof obj.camera === 'object' ? obj.camera : {}) as Record<string, unknown>;
  const rawSite = (obj.siteConfig && typeof obj.siteConfig === 'object' ? obj.siteConfig : {}) as Record<string, unknown>;

  const rawPages = Array.isArray(obj.pages)
    ? (obj.pages as unknown[])
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
        .map((p, i): ScenePage => ({
          id: str(p.id, nextId('page')),
          name: str(p.name, `Экран ${i + 1}`),
          transitionKind: (['magic-move', 'fade', 'slide-left', 'zoom', 'instant'].includes(String(p.transitionKind))
            ? String(p.transitionKind)
            : 'magic-move') as ScenePage['transitionKind'],
          transitionDuration: num(p.transitionDuration, 0.55, 0.1, 3),
          snapshots:
            p.snapshots && typeof p.snapshots === 'object' && !Array.isArray(p.snapshots)
              ? (p.snapshots as Record<string, PageLayerSnapshot>)
              : {},
        }))
    : [];

  const pages: ScenePage[] =
    rawPages.length > 0
      ? rawPages
      : [{ id: 'page_1', name: 'Экран 1', snapshots: capturePageSnapshots(layers) }];
  const activePageId =
    typeof obj.activePageId === 'string' && pages.some((p) => p.id === obj.activePageId)
      ? obj.activePageId
      : pages[0].id;

  const scene: SceneState = {
    name: str(obj.name, 'Untitled Scene'),
    width: Math.round(num(obj.width, 1920, 64, 7680)),
    height: Math.round(num(obj.height, 1080, 64, 4320)),
    duration: num(obj.duration, 5, 0.5, 600),
    fps: Math.round(num(obj.fps, 60, 12, 240)),
    background,
    groups,
    layers,
    pages,
    activePageId,
    camera: {
      zoom: num(rawCam.zoom, DEFAULT_CAMERA.zoom, 0.2, 5),
      x: num(rawCam.x, DEFAULT_CAMERA.x, -2, 2),
      y: num(rawCam.y, DEFAULT_CAMERA.y, -2, 2),
      rotation: num(rawCam.rotation, DEFAULT_CAMERA.rotation, -360, 360),
      shake: num(rawCam.shake, DEFAULT_CAMERA.shake, 0, 100),
      audioShake: num(rawCam.audioShake, DEFAULT_CAMERA.audioShake, 0, 100),
    },
    post: {
      grain: num(rawPost.grain, 12, 0, 100),
      vignette: num(rawPost.vignette, 30, 0, 100),
      chromatic: num(rawPost.chromatic, 10, 0, 100),
      motionBlur: num(rawPost.motionBlur, 0, 0, 100),
      ripple: num(rawPost.ripple, 0, 0, 100),
      wave: num(rawPost.wave, 0, 0, 100),
      bloom: num(rawPost.bloom, 0, 0, 100),
    },
    siteConfig: {
      ...DEFAULT_SITE_CONFIG,
      ...(rawSite as Partial<SceneState['siteConfig']>),
    },
  };

  return { ok: true, scene, warnings };
}
