import { AnimatableProp, EasingKind, Keyframe, Layer, SceneState } from '../types';

export interface InteractiveRuntimeOverride {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  dRot: number;
  dTiltX?: number;
  dTiltY?: number;
  opacityMul: number;
  dBlur: number;
  dRefraction: number;
  dGlow: number;
  dCornerRadius: number;
  cornerRadiusMix?: number; // 0..1 when exact targetCornerRadius is active
  targetCornerRadius?: number;
  colorMix: number; // 0..1
  targetColor: string;
}

export function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0.002) return hexA;
  if (clamped >= 0.998) return hexB;
  const parse = (h: string) => {
    const c = (h || '#ffffff').replace('#', '');
    const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c.padEnd(6, '0');
    const n = parseInt(full.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const a = parse(hexA);
  const b = parse(hexB);
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped);
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped);
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

export function evaluateCubicBezier(
  t: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const sampleX = (u: number) =>
    ((3 * x1 - 3 * x2 + 1) * u + (3 * x2 - 6 * x1)) * u * u + 3 * x1 * u;
  const sampleDX = (u: number) =>
    (3 * (3 * x1 - 3 * x2 + 1) * u + 2 * (3 * x2 - 6 * x1)) * u + 3 * x1;
  const sampleY = (u: number) =>
    ((3 * y1 - 3 * y2 + 1) * u + (3 * y2 - 6 * y1)) * u * u + 3 * y1 * u;

  let u = t;
  for (let i = 0; i < 8; i++) {
    const err = sampleX(u) - t;
    if (Math.abs(err) < 1e-5) break;
    const dx = sampleDX(u);
    if (Math.abs(dx) < 1e-6) break;
    u -= err / dx;
  }

  if (u < 0 || u > 1 || Number.isNaN(u)) {
    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5;
      if (sampleX(mid) < t) lo = mid;
      else hi = mid;
      u = mid;
    }
  }

  return sampleY(u);
}

export function applyEasing(
  t: number,
  easing: EasingKind,
  bezier?: [number, number, number, number]
): number {
  const x = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return x;
    case 'easeInOut':
      return evaluateCubicBezier(x, 0.45, 0, 0.55, 1);
    case 'easeOutExpo':
      return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
    case 'easeOutBack': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'spring': {
      if (x === 0 || x === 1) return x;
      const decay = 6.5;
      const freq = 14.0;
      return 1 - Math.exp(-decay * x) * Math.cos(freq * x);
    }
    case 'custom': {
      const [x1, y1, x2, y2] = bezier ?? [0.22, 1, 0.36, 1];
      return evaluateCubicBezier(x, x1, y1, x2, y2);
    }
    default:
      return x;
  }
}

export function sampleTrack(
  keyframes: Keyframe[] | undefined,
  fallback: number,
  time: number
): number {
  if (!keyframes || keyframes.length === 0) return fallback;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  if (time <= sorted[0].time) return sorted[0].value;
  if (time >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (time >= k0.time && time <= k1.time) {
      const span = k1.time - k0.time;
      if (span <= 1e-6) return k1.value;
      const rawT = (time - k0.time) / span;
      const eased = applyEasing(rawT, k0.easing, k0.bezier);
      return k0.value + (k1.value - k0.value) * eased;
    }
  }
  return fallback;
}

export function evaluateLayerAtTime<T extends Layer>(
  layer: T,
  time: number,
  sceneDuration = 10,
  includeTransitions = true
): T {
  const kf = layer.keyframes;
  const evalProp = (prop: AnimatableProp, base: number) =>
    kf && kf[prop]?.length ? sampleTrack(kf[prop], base, time) : base;

  let x = evalProp('x', layer.x);
  let y = evalProp('y', layer.y);
  let width = Math.max(8, evalProp('width', layer.width));
  let height = Math.max(8, evalProp('height', layer.height));
  let rotation = evalProp('rotation', layer.rotation);
  let tiltX = evalProp('tiltX', layer.tiltX ?? 0);
  let tiltY = evalProp('tiltY', layer.tiltY ?? 0);
  let opacity = Math.max(0, Math.min(1, evalProp('opacity', layer.opacity)));
  let extraBlur = 0;

  // Visibility window (inTime..outTime) + Enter / Exit transitions
  const inT = layer.inTime ?? 0;
  const outT = layer.outTime ?? sceneDuration;

  if (includeTransitions) {
    if (time < inT || time > outT) {
      opacity = 0;
    } else {
      const enterDur = Math.max(0.01, layer.enterDuration ?? 0.5);
      const exitDur = Math.max(0.01, layer.exitDuration ?? 0.5);

      if (layer.enterAnim && layer.enterAnim !== 'none' && time < inT + enterDur) {
        const p = Math.max(0, Math.min(1, (time - inT) / enterDur));
        const enterEase = layer.enterEasing ?? (layer.enterAnim === 'pop' ? 'easeOutBack' : 'easeOutExpo');
        const e = applyEasing(p, enterEase);
        if (layer.enterAnim === 'fade') {
          opacity *= e;
        } else if (layer.enterAnim === 'pop') {
          opacity *= Math.min(1, p * 2.5);
          const s = Math.max(0.05, e);
          width *= s;
          height *= s;
        } else if (layer.enterAnim === 'slide-up') {
          opacity *= Math.min(1, p * 1.8);
          y += (1 - e) * 0.08;
        } else if (layer.enterAnim === 'slide-down') {
          opacity *= Math.min(1, p * 1.8);
          y -= (1 - e) * 0.08;
        } else if (layer.enterAnim === 'blur') {
          opacity *= e;
          extraBlur += (1 - e) * 28;
        } else if (layer.enterAnim === 'zoom-blur') {
          opacity *= e;
          const s = 1 + (1 - e) * 0.38;
          width *= s;
          height *= s;
          extraBlur += (1 - e) * 26;
        } else if (layer.enterAnim === 'flip') {
          opacity *= Math.min(1, p * 2.2);
          tiltY += (1 - e) * 72;
          tiltX += (1 - e) * 14;
        } else if (layer.enterAnim === 'glitch') {
          const jitter = 1 - e;
          x += Math.sin(p * 47.0) * jitter * 0.045;
          y += Math.cos(p * 31.0) * jitter * 0.018;
          const flicker = p > 0.12 && Math.sin(p * 60.0) > -0.65 ? Math.min(1, p * 2.2) : p * 0.4;
          opacity *= flicker;
        }
      }

      if (layer.exitAnim && layer.exitAnim !== 'none' && time > outT - exitDur) {
        const p = Math.max(0, Math.min(1, (outT - time) / exitDur));
        const exitEase = layer.exitEasing ?? 'easeInOut';
        const e = applyEasing(p, exitEase);
        if (layer.exitAnim === 'fade') {
          opacity *= e;
        } else if (layer.exitAnim === 'pop') {
          opacity *= Math.min(1, p * 2.2);
          const s = Math.max(0.05, e);
          width *= s;
          height *= s;
        } else if (layer.exitAnim === 'slide-up') {
          opacity *= e;
          y -= (1 - e) * 0.08;
        } else if (layer.exitAnim === 'slide-down') {
          opacity *= e;
          y += (1 - e) * 0.08;
        } else if (layer.exitAnim === 'blur') {
          opacity *= e;
          extraBlur += (1 - e) * 28;
        } else if (layer.exitAnim === 'zoom-blur') {
          opacity *= e;
          const s = 1 + (1 - e) * 0.38;
          width *= s;
          height *= s;
          extraBlur += (1 - e) * 26;
        } else if (layer.exitAnim === 'flip') {
          opacity *= Math.min(1, p * 2.2);
          tiltY -= (1 - e) * 72;
          tiltX -= (1 - e) * 14;
        } else if (layer.exitAnim === 'glitch') {
          const jitter = 1 - e;
          x += Math.sin(p * 47.0) * jitter * 0.045;
          y += Math.cos(p * 31.0) * jitter * 0.018;
          const flicker = p > 0.12 && Math.sin(p * 60.0) > -0.65 ? Math.min(1, p * 2.2) : p * 0.4;
          opacity *= flicker;
        }
      }
    }
  }

  const baseEvaluated = {
    ...layer,
    x,
    y,
    width: Math.max(4, width),
    height: Math.max(4, height),
    rotation,
    tiltX,
    tiltY,
    opacity: Math.max(0, Math.min(1, opacity)),
  };

  if (layer.type === 'shape') {
    return {
      ...baseEvaluated,
      cornerRadius: Math.max(0, evalProp('cornerRadius', layer.cornerRadius)),
      blur: Math.max(0, evalProp('blur', layer.blur) + extraBlur),
      refraction: Math.max(0, evalProp('refraction', layer.refraction)),
      glow: Math.max(0, evalProp('glow', layer.glow)),
      mergeStrength: Math.max(0, evalProp('mergeStrength', layer.mergeStrength)),
    } as T;
  }

  if (layer.type === 'text' || layer.type === 'svg') {
    return {
      ...baseEvaluated,
      blur: Math.max(0, evalProp('blur', layer.blur) + extraBlur),
      refraction: Math.max(0, evalProp('refraction', layer.refraction)),
      glow: Math.max(0, evalProp('glow', layer.glow)),
    } as T;
  }

  return {
    ...baseEvaluated,
    cornerRadius: Math.max(0, evalProp('cornerRadius', layer.cornerRadius)),
    blur: Math.max(0, evalProp('blur', layer.blur) + extraBlur),
  } as T;
}

/**
 * Evaluates all layers in the scene with full Parenting (parentId) transform inheritance
 * + interactive runtime overrides!
 */
export function evaluateSceneLayers(
  scene: SceneState,
  time: number,
  overrides?: Record<string, InteractiveRuntimeOverride>,
  audioEnergy = 0
): Layer[] {
  const rawMap = new Map<string, Layer>();
  const evMap = new Map<string, Layer>();
  const hiddenGroups = new Set<string>(
    (scene.groups ?? []).filter((g) => !g.visible).map((g) => g.id)
  );

  for (const l of scene.layers) {
    rawMap.set(l.id, l);
    let ev = evaluateLayerAtTime(l, time, scene.duration);

    if (l.groupId && hiddenGroups.has(l.groupId)) {
      ev = { ...ev, visible: false, opacity: 0 };
    }

    // Apply audio reactivity (FFT bass pulse)
    if (audioEnergy > 0.005) {
      const aScale = 1 + audioEnergy * ((l.audioScale ?? 0) / 100) * 0.42;
      const aGlow = audioEnergy * ((l.audioGlow ?? 0) / 100) * 65;
      const aRefr = audioEnergy * ((l.audioRefraction ?? 0) / 100) * 45;
      ev = {
        ...ev,
        width: ev.width * aScale,
        height: ev.height * aScale,
        ...(ev.type === 'shape' || ev.type === 'text' || ev.type === 'svg'
          ? {
              glow: Math.min(100, ev.glow + aGlow),
              refraction: Math.min(100, ev.refraction + aRefr),
            }
          : {}),
      } as Layer;
    }

    const ov = overrides?.[l.id];
    if (ov) {
      const basePatched: Layer = {
        ...ev,
        x: ev.x + ov.dx,
        y: ev.y + ov.dy,
        width: Math.max(4, ev.width * ov.scaleX),
        height: Math.max(4, ev.height * ov.scaleY),
        rotation: ev.rotation + ov.dRot,
        tiltX: (ev.tiltX ?? 0) + (ov.dTiltX ?? 0),
        tiltY: (ev.tiltY ?? 0) + (ov.dTiltY ?? 0),
        opacity: Math.max(0, Math.min(1, ev.opacity * ov.opacityMul)),
      };
      if (basePatched.type === 'shape') {
        basePatched.blur = Math.max(0, basePatched.blur + ov.dBlur);
        basePatched.refraction = Math.max(0, Math.min(100, basePatched.refraction + ov.dRefraction));
        basePatched.glow = Math.max(0, Math.min(100, basePatched.glow + ov.dGlow));
        if ((ov.cornerRadiusMix ?? 0) > 0.002 && typeof ov.targetCornerRadius === 'number') {
          basePatched.cornerRadius = Math.max(
            0,
            basePatched.cornerRadius + (ov.targetCornerRadius - basePatched.cornerRadius) * (ov.cornerRadiusMix ?? 0)
          );
        } else {
          basePatched.cornerRadius = Math.max(0, basePatched.cornerRadius + ov.dCornerRadius);
        }
        if (ov.colorMix > 0.002) {
          basePatched.color1 = lerpHexColor(basePatched.color1, ov.targetColor, ov.colorMix);
        }
      } else if (basePatched.type === 'text' || basePatched.type === 'svg') {
        basePatched.blur = Math.max(0, basePatched.blur + ov.dBlur);
        basePatched.refraction = Math.max(0, Math.min(100, basePatched.refraction + ov.dRefraction));
        basePatched.glow = Math.max(0, Math.min(100, basePatched.glow + ov.dGlow));
        if (ov.colorMix > 0.002) {
          basePatched.color = lerpHexColor(basePatched.color, ov.targetColor, ov.colorMix);
        }
      } else {
        basePatched.blur = Math.max(0, basePatched.blur + ov.dBlur);
        if ((ov.cornerRadiusMix ?? 0) > 0.002 && typeof ov.targetCornerRadius === 'number') {
          basePatched.cornerRadius = Math.max(
            0,
            basePatched.cornerRadius + (ov.targetCornerRadius - basePatched.cornerRadius) * (ov.cornerRadiusMix ?? 0)
          );
        } else {
          basePatched.cornerRadius = Math.max(0, basePatched.cornerRadius + ov.dCornerRadius);
        }
      }
      evMap.set(l.id, basePatched);
    } else {
      evMap.set(l.id, ev);
    }
  }

  // Compute world transform delta of any parent layer relative to its static base pose
  const resolved = new Map<string, Layer>();
  const visiting = new Set<string>();

  const resolve = (id: string): Layer => {
    const cached = resolved.get(id);
    if (cached) return cached;
    const cur = evMap.get(id)!;
    if (!cur.parentId || !evMap.has(cur.parentId) || visiting.has(id)) {
      resolved.set(id, cur);
      return cur;
    }

    visiting.add(id);
    const parentNow = resolve(cur.parentId);
    const parentBase = rawMap.get(cur.parentId)!;
    visiting.delete(id);

    // Parent's dynamic displacement, scale ratio, and rotation delta
    const pDx = parentNow.x - parentBase.x;
    const pDy = parentNow.y - parentBase.y;
    const pScaleX = parentNow.width / Math.max(1, parentBase.width);
    const pScaleY = parentNow.height / Math.max(1, parentBase.height);
    const pScale = (pScaleX + pScaleY) * 0.5;
    const pDRotDeg = parentNow.rotation - parentBase.rotation;
    const pDRotRad = (pDRotDeg * Math.PI) / 180;

    // Offset from parent base anchor in pixels, scaled and rotated by parent's delta
    const relPxX = (cur.x - parentBase.x) * scene.width * pScaleX;
    const relPxY = (cur.y - parentBase.y) * scene.height * pScaleY;
    const rotX = relPxX * Math.cos(pDRotRad) - relPxY * Math.sin(pDRotRad);
    const rotY = relPxX * Math.sin(pDRotRad) + relPxY * Math.cos(pDRotRad);

    const worldX = parentBase.x + pDx + rotX / scene.width;
    const worldY = parentBase.y + pDy + rotY / scene.height;

    const finalLayer: Layer = {
      ...cur,
      x: worldX,
      y: worldY,
      width: Math.max(4, cur.width * pScaleX),
      height: Math.max(4, cur.height * pScaleY),
      rotation: cur.rotation + pDRotDeg,
      opacity: cur.opacity * (parentNow.visible ? Math.min(1, parentNow.opacity / Math.max(0.01, parentBase.opacity)) : 0),
      ...(cur.type === 'text' ? { fontSize: Math.max(8, cur.fontSize * pScale) } : {}),
    };

    resolved.set(id, finalLayer);
    return finalLayer;
  };

  return scene.layers.map((l) => resolve(l.id));
}

export function getLayerCenterPx(
  layer: Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'anchorX' | 'anchorY'>,
  canvasW: number,
  canvasH: number
): { cx: number; cy: number } {
  const ax = layer.anchorX ?? 0.5;
  const ay = layer.anchorY ?? 0.5;
  const px = layer.x * canvasW;
  const py = layer.y * canvasH;
  if (ax === 0.5 && ay === 0.5) return { cx: px, cy: py };

  const dx = (0.5 - ax) * layer.width;
  const dy = (0.5 - ay) * layer.height;
  const rad = (layer.rotation * Math.PI) / 180;
  const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
  return { cx: px + rx, cy: py + ry };
}
