import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnimatableProp,
  CameraState,
  DEFAULT_CAMERA,
  DEFAULT_SITE_CONFIG,
  DragAxis,
  Keyframe,
  Layer,
  PageTransitionKind,
  ScenePage,
  SceneState,
  ShapeKind,
  SiteExportConfig,
} from './types';
import {
  InteractiveRuntimeOverride,
  LiquidWebGLRenderer,
  WebGLGpuInfo,
} from './engine/webglRenderer';
import { capturePageSnapshots, validateAndNormalizeScene } from './engine/sceneValidation';
import { AudioTrackData, LiquidAudioEngine } from './engine/audioEngine';
import {
  createDefaultShape,
  createDefaultText,
  createImageLayer,
  createLayerGroup,
  createSvgLayer,
  createVideoLayer,
  nextId,
  SCENE_PRESETS,
} from './engine/presets';
import { SiteBlockTemplate } from './engine/siteBlocks';
import {
  evaluateLayerAtTime,
  evaluateSceneLayers,
  getLayerCenterPx,
} from './engine/easing';
import { exportCanvasPNG, exportSceneMP4 } from './engine/exporter';
import { TopBar } from './components/TopBar';
import { LeftSidebar } from './components/LeftSidebar';
import { SiteBuilderPanel } from './components/SiteBuilderPanel';
import { CanvasViewport } from './components/CanvasViewport';
import { RightInspector } from './components/RightInspector';
import { Timeline } from './components/Timeline';
import { ExportModal } from './components/ExportModal';
import { AppSettings, DEFAULT_APP_SETTINGS, SettingsModal } from './components/SettingsModal';
import { CommandItem, CommandPaletteModal } from './components/CommandPaletteModal';
import { useLang } from './i18n';

const AUTOSAVE_KEY = 'liquid_studio_v4_autosave';
const SETTINGS_KEY = 'liquid_studio_settings_v1';

function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      return { ...DEFAULT_APP_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_APP_SETTINGS };
}
const GROUP_COLORS = ['#6366f1', '#38bdf8', '#ec4899', '#10b981', '#f59e0b', '#a855f7'];

const ANIMATABLE_KEYS = new Set<string>([
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'tiltX',
  'tiltY',
  'opacity',
  'cornerRadius',
  'blur',
  'refraction',
  'glow',
  'mergeStrength',
]);

interface PreviewLayerPhysics {
  toggled: boolean;
  hovered: boolean;
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  dRot: number;
  dTiltX: number;
  dTiltY: number;
  opMul: number;
  dBlur: number;
  dRefraction: number;
  dGlow: number;
  dCornerRadius: number;
  crMix: number;
  targetCornerRadius: number;
  colorMix: number;
  targetColor: string;
  tDx: number;
  tDy: number;
  tScaleX: number;
  tScaleY: number;
  tDRot: number;
  tTiltX: number;
  tTiltY: number;
  tOpMul: number;
  tDBlur: number;
  tDRefraction: number;
  tDGlow: number;
  tDCornerRadius: number;
  tCrMix: number;
  tColorMix: number;
  dragDx: number;
  dragDy: number;
}

function normalizeScene(parsed: SceneState): SceneState {
  const res = validateAndNormalizeScene(parsed);
  if (res.ok) return res.scene;
  const fallback = validateAndNormalizeScene(SCENE_PRESETS[0].create());
  return fallback.ok ? fallback.scene : SCENE_PRESETS[0].create();
}

function loadInitialScene(): SceneState {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const res = validateAndNormalizeScene(parsed);
      if (res.ok) return res.scene;
      console.warn('[Liquid Studio] Invalid autosave discarded:', res.error);
    }
  } catch (err) {
    console.warn('[Liquid Studio] Corrupt autosave discarded:', err);
  }
  return normalizeScene(SCENE_PRESETS[0].create());
}

export const App: React.FC = () => {
  const [scene, setScene] = useState<SceneState>(loadInitialScene);
  const [mode, setMode] = useState<'editor' | 'site-builder'>('editor');
  const [past, setPast] = useState<SceneState[]>([]);
  const [future, setFuture] = useState<SceneState[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const init = loadInitialScene();
    return init.layers.find((l) => l.type === 'shape')?.id ?? init.layers[0]?.id ?? null;
  });
  const [currentTime, setCurrentTime] = useState(0.8);
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoKey, setAutoKey] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [previewPageId, setPreviewPageId] = useState<string>(() => loadInitialScene().activePageId);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings);
  const { toggleLang } = useLang();
  const [savedLabel, setSavedLabel] = useState('');
  const [audioTrack, setAudioTrack] = useState<AudioTrackData | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [gpuInfo, setGpuInfo] = useState<WebGLGpuInfo | null>(null);
  const [dismissedSwWarn, setDismissedSwWarn] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'warn' | 'info'; text: string } | null>(null);

  const lastGestureHistoryRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((kind: 'error' | 'warn' | 'info', text: string, durationMs = 7000) => {
    setNotice({ kind, text });
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), durationMs);
  }, []);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playheadDomRef = useRef<HTMLDivElement | null>(null);
  const timecodeDomRef = useRef<HTMLSpanElement | null>(null);
  const fpsDomRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<LiquidWebGLRenderer | null>(null);
  const audioRef = useRef<LiquidAudioEngine>(new LiquidAudioEngine());
  const sceneRef = useRef(scene);
  const timeRef = useRef(currentTime);
  const rangeEndRef = useRef<number | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const autoKeyRef = useRef(autoKey);
  const previewModeRef = useRef(previewMode);
  const previewScaleRef = useRef<number>(settings.previewScale);
  previewScaleRef.current = settings.previewScale;

  const previewPhysRef = useRef<Record<string, PreviewLayerPhysics>>({});
  const previewDampRateRef = useRef<number>(11);
  const previewPointerRef = useRef({ x: 0.5, y: 0.5, active: false });
  const previewDragRef = useRef<{
    id: string;
    axis: DragAxis;
    springBack: boolean;
    bounded: boolean;
    limitX: number;
    limitY: number;
    startX: number;
    startY: number;
    baseDx: number;
    baseDy: number;
  } | null>(null);

  sceneRef.current = scene;
  if (!isPlaying) {
    timeRef.current = currentTime;
  }
  isPlayingRef.current = isPlaying;
  autoKeyRef.current = autoKey;
  previewModeRef.current = previewMode;

  // Initialize WebGL2 renderer
  useEffect(() => {
    try {
      const renderer = new LiquidWebGLRenderer();
      rendererRef.current = renderer;
      setGpuInfo(renderer.gpuInfo);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL2 init failed');
    }
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      audioRef.current.stop();
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Debounced autosave to localStorage
  useEffect(() => {
    if (!settings.autoSave) return;
    const timer = setTimeout(() => {
      try {
        const serialized = JSON.stringify(scene);
        if (serialized.length < 3_500_000) {
          localStorage.setItem(AUTOSAVE_KEY, serialized);
          setSavedLabel('✓');
          setTimeout(() => setSavedLabel(''), 1800);
        }
      } catch {
        // quota exceeded (e.g. huge base64 image)
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [scene, settings.autoSave]);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleResetProject = useCallback(() => {
    try {
      localStorage.removeItem(AUTOSAVE_KEY);
    } catch {
      // ignore
    }
    const fresh = normalizeScene(SCENE_PRESETS[0].create());
    rendererRef.current?.resetSceneResources(fresh);
    previewPhysRef.current = {};
    rangeEndRef.current = null;
    setPast([]);
    setFuture([]);
    setScene(fresh);
    setPreviewPageId(fresh.activePageId);
    setSelectedId(fresh.layers.find((l) => l.type === 'shape')?.id ?? fresh.layers[0]?.id ?? null);
    timeRef.current = 0;
    setCurrentTime(0);
    setIsPlaying(true);
  }, []);

  // Sync audio playback with isPlaying
  useEffect(() => {
    if (isPlaying && !isExportingVideo && audioTrack) {
      audioRef.current.playFrom(timeRef.current);
    } else {
      audioRef.current.stop();
    }
  }, [isPlaying, isExportingVideo, audioTrack]);

  const ensurePhys = (id: string): PreviewLayerPhysics => {
    if (!previewPhysRef.current[id]) {
      const raw = sceneRef.current.layers.find((l) => l.id === id);
      const hidden = !!raw?.hiddenInitially;
      previewPhysRef.current[id] = {
        toggled: false,
        hovered: false,
        dx: 0,
        dy: 0,
        scaleX: hidden ? 0.85 : 1,
        scaleY: hidden ? 0.85 : 1,
        dRot: 0,
        dTiltX: 0,
        dTiltY: 0,
        opMul: hidden ? 0 : 1,
        dBlur: 0,
        dRefraction: 0,
        dGlow: 0,
        dCornerRadius: 0,
        crMix: 0,
        targetCornerRadius: 24,
        colorMix: 0,
        targetColor: '#ec4899',
        tDx: 0,
        tDy: 0,
        tScaleX: hidden ? 0.85 : 1,
        tScaleY: hidden ? 0.85 : 1,
        tDRot: 0,
        tTiltX: 0,
        tTiltY: 0,
        tOpMul: hidden ? 0 : 1,
        tDBlur: 0,
        tDRefraction: 0,
        tDGlow: 0,
        tDCornerRadius: 0,
        tCrMix: 0,
        tColorMix: 0,
        dragDx: 0,
        dragDy: 0,
      };
    }
    return previewPhysRef.current[id];
  };

  const renderNow = useCallback(
    (
      s: SceneState,
      t: number,
      scale = 1,
      overrides?: Record<string, InteractiveRuntimeOverride>
    ) => {
      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (!canvas || !renderer) return;
      const energy = audioRef.current.getEnergyAt(t);
      renderer.renderToCanvas(canvas, s, t, scale, overrides, energy);
    },
    []
  );

  useEffect(() => {
    if (!isExportingVideo && !isPlaying && !previewMode) {
      const t0 = performance.now();
      renderNow(scene, currentTime, settings.previewScale);
      const dtMs = performance.now() - t0;
      if (fpsDomRef.current) {
        fpsDomRef.current.textContent = `IDLE · ${dtMs.toFixed(1)}ms`;
        fpsDomRef.current.style.color = '#94a3b8';
      }
    }
  }, [scene, currentTime, isPlaying, previewMode, isExportingVideo, settings.previewScale, renderNow]);

  useEffect(() => {
    if ((!isPlaying && !previewMode) || isExportingVideo) return;
    let rafId = 0;
    let lastNow = performance.now();
    let fpsFrames = 0;
    let fpsWindowStart = lastNow;
    let renderMsSum = 0;

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - lastNow) / 1000));
      lastNow = now;
      const curScene = sceneRef.current;

      if (isPlayingRef.current) {
        const dur = Math.max(0.5, curScene.duration);
        let nextT = Math.max(0, timeRef.current + dt);
        if (rangeEndRef.current !== null && nextT >= rangeEndRef.current) {
          nextT = rangeEndRef.current;
          rangeEndRef.current = null;
          isPlayingRef.current = false;
          setIsPlaying(false);
          setCurrentTime(nextT);
        } else if (nextT >= dur) {
          nextT = nextT % dur;
        }
        timeRef.current = nextT;
        // Direct DOM playhead & timecode updates -> ZERO React re-renders during playback!
        if (playheadDomRef.current) {
          playheadDomRef.current.style.left = `${Math.min(100, (nextT / dur) * 100)}%`;
        }
        if (timecodeDomRef.current) {
          timecodeDomRef.current.textContent = `${nextT.toFixed(2)}s`;
        }
      }

      let overrides: Record<string, InteractiveRuntimeOverride> | undefined;
      if (previewModeRef.current) {
        overrides = {};
        const damp = 1 - Math.exp(-previewDampRateRef.current * Math.max(dt, 0.001));
        const ptr = previewPointerRef.current;
        for (const l of curScene.layers) {
          const st = ensurePhys(l.id);
          const ia = l.interaction;
          if (ia?.trigger === 'drag') {
            st.tDx = st.dragDx;
            st.tDy = st.dragDy;
          } else if (ia?.trigger === 'cursor-follow' && ptr.active) {
            st.tDx = (ptr.x - l.x) * 0.35;
            st.tDy = (ptr.y - l.y) * 0.35;
          }

          // Interactive 3D Hover Tilt toward cursor!
          if ((l.hover3DTilt ?? 0) > 0.5) {
            if (ptr.active) {
              const rx = Math.max(-1, Math.min(1, (ptr.x - l.x) * 3.2));
              const ry = Math.max(-1, Math.min(1, (ptr.y - l.y) * 3.2));
              st.tTiltY = rx * (l.hover3DTilt ?? 0);
              st.tTiltX = -ry * (l.hover3DTilt ?? 0);
            } else {
              st.tTiltX = 0;
              st.tTiltY = 0;
            }
          }

          st.dx += (st.tDx - st.dx) * damp;
          st.dy += (st.tDy - st.dy) * damp;
          st.scaleX += (st.tScaleX - st.scaleX) * damp;
          st.scaleY += (st.tScaleY - st.scaleY) * damp;
          st.dRot += (st.tDRot - st.dRot) * damp;
          st.dTiltX += (st.tTiltX - st.dTiltX) * damp;
          st.dTiltY += (st.tTiltY - st.dTiltY) * damp;
          st.opMul += (st.tOpMul - st.opMul) * damp;
          st.dBlur += (st.tDBlur - st.dBlur) * damp;
          st.dRefraction += (st.tDRefraction - st.dRefraction) * damp;
          st.dGlow += (st.tDGlow - st.dGlow) * damp;
          st.dCornerRadius += (st.tDCornerRadius - st.dCornerRadius) * damp;
          st.crMix += (st.tCrMix - st.crMix) * damp;
          st.colorMix += (st.tColorMix - st.colorMix) * damp;
          overrides[l.id] = {
            dx: Number.isFinite(st.dx) ? st.dx : 0,
            dy: Number.isFinite(st.dy) ? st.dy : 0,
            scaleX: Number.isFinite(st.scaleX) ? st.scaleX : 1,
            scaleY: Number.isFinite(st.scaleY) ? st.scaleY : 1,
            dRot: Number.isFinite(st.dRot) ? st.dRot : 0,
            dTiltX: Number.isFinite(st.dTiltX) ? st.dTiltX : 0,
            dTiltY: Number.isFinite(st.dTiltY) ? st.dTiltY : 0,
            opacityMul: Number.isFinite(st.opMul) ? st.opMul : 1,
            dBlur: Number.isFinite(st.dBlur) ? st.dBlur : 0,
            dRefraction: Number.isFinite(st.dRefraction) ? st.dRefraction : 0,
            dGlow: Number.isFinite(st.dGlow) ? st.dGlow : 0,
            dCornerRadius: Number.isFinite(st.dCornerRadius) ? st.dCornerRadius : 0,
            cornerRadiusMix: Number.isFinite(st.crMix) ? st.crMix : 0,
            targetCornerRadius: st.targetCornerRadius,
            colorMix: Number.isFinite(st.colorMix) ? st.colorMix : 0,
            targetColor: st.targetColor || '#ec4899',
          };
        }
      }

      const rStart = performance.now();
      renderNow(curScene, Math.max(0, timeRef.current), previewScaleRef.current, overrides);
      renderMsSum += performance.now() - rStart;
      fpsFrames += 1;

      const elapsed = now - fpsWindowStart;
      if (elapsed >= 250) {
        if (fpsDomRef.current) {
          const fpsVal = Math.round((fpsFrames * 1000) / Math.max(1, elapsed));
          const avgMs = (renderMsSum / Math.max(1, fpsFrames)).toFixed(1);
          fpsDomRef.current.textContent = `${fpsVal} FPS · ${avgMs}ms`;
          fpsDomRef.current.style.color = fpsVal >= 50 ? '#4ade80' : fpsVal >= 30 ? '#fbbf24' : '#f87171';
        }
        fpsFrames = 0;
        renderMsSum = 0;
        fpsWindowStart = now;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, previewMode, isExportingVideo, renderNow]);

  const findInteractiveOwner = (layer: Layer): Layer | null => {
    const map = new Map(sceneRef.current.layers.map((l) => [l.id, l]));
    let cur: Layer | undefined = layer;
    let guard = 0;
    while (cur && guard < 10) {
      if (cur.interaction.trigger !== 'none') return cur;
      cur = cur.parentId ? map.get(cur.parentId) : undefined;
      guard += 1;
    }
    return null;
  };

  const hitTestPreview = (nx: number, ny: number): Layer | null => {
    const curScene = sceneRef.current;
    const overrides: Record<string, InteractiveRuntimeOverride> = {};
    for (const l of curScene.layers) {
      const st = ensurePhys(l.id);
      overrides[l.id] = {
        dx: st.dx,
        dy: st.dy,
        scaleX: st.scaleX,
        scaleY: st.scaleY,
        dRot: st.dRot,
        dTiltX: st.dTiltX,
        dTiltY: st.dTiltY,
        opacityMul: st.opMul,
        dBlur: st.dBlur,
        dRefraction: st.dRefraction,
        dGlow: st.dGlow,
        dCornerRadius: st.dCornerRadius,
        colorMix: st.colorMix,
        targetColor: st.targetColor,
      };
    }
    const evaluated = evaluateSceneLayers(curScene, timeRef.current, overrides);
    const px = nx * curScene.width;
    const py = ny * curScene.height;
    const rawMap = new Map(curScene.layers.map((l) => [l.id, l]));

    for (let i = evaluated.length - 1; i >= 0; i--) {
      const l = evaluated[i];
      if (!l.visible || l.opacity < 0.02) continue;
      const { cx, cy } = getLayerCenterPx(l, curScene.width, curScene.height);
      const rad = (-l.rotation * Math.PI) / 180;
      const dx = px - cx;
      const dy = py - cy;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(lx) <= Math.max(l.width * 0.5, 36) && Math.abs(ly) <= Math.max(l.height * 0.5, 36)) {
        const raw = rawMap.get(l.id);
        if (raw) {
          const owner = findInteractiveOwner(raw);
          if (owner) return owner;
        }
      }
    }
    return null;
  };

  const applyMagicMoveToPage = useCallback(
    (
      targetPageId: string,
      overrideKind?: PageTransitionKind,
      overrideDuration?: number
    ) => {
      const curScene = sceneRef.current;
      const pg = (curScene.pages ?? []).find((p) => p.id === targetPageId);
      if (!pg || !pg.snapshots) return;
      const pKind: PageTransitionKind = overrideKind ?? pg.transitionKind ?? 'magic-move';
      const pDur = Math.max(0.1, overrideDuration ?? pg.transitionDuration ?? 0.55);
      previewDampRateRef.current = Math.max(2.5, Math.min(40, 6.0 / pDur));
      setPreviewPageId(targetPageId);

      for (const ly of curScene.layers) {
        const snap = pg.snapshots[ly.id];
        if (!snap) continue;
        const ls = ensurePhys(ly.id);
        ls.tDx = snap.x - ly.x;
        ls.tDy = snap.y - ly.y;
        ls.tScaleX = snap.width / Math.max(1, ly.width);
        ls.tScaleY = snap.height / Math.max(1, ly.height);
        ls.tDRot = snap.rotation - ly.rotation;
        ls.tTiltX = (snap.tiltX ?? 0) - (ly.tiltX ?? 0);
        ls.tTiltY = (snap.tiltY ?? 0) - (ly.tiltY ?? 0);
        ls.tOpMul = snap.visible ? snap.opacity / Math.max(0.01, ly.opacity) : 0;
        if (typeof snap.cornerRadius === 'number') {
          ls.targetCornerRadius = snap.cornerRadius;
          ls.tCrMix = 1;
        }
        if (pKind === 'instant') {
          ls.dx = ls.tDx;
          ls.dy = ls.tDy;
          ls.scaleX = ls.tScaleX;
          ls.scaleY = ls.tScaleY;
          ls.dRot = ls.tDRot;
          ls.dTiltX = ls.tTiltX;
          ls.dTiltY = ls.tTiltY;
          ls.opMul = ls.tOpMul;
          ls.crMix = ls.tCrMix;
        } else if (pKind === 'fade') {
          ls.dx = ls.tDx;
          ls.dy = ls.tDy;
          ls.scaleX = ls.tScaleX;
          ls.scaleY = ls.tScaleY;
          ls.dRot = ls.tDRot;
          ls.opMul = 0;
        } else if (pKind === 'slide-left') {
          ls.dx = ls.tDx + 0.26;
          ls.dy = ls.tDy;
          ls.scaleX = ls.tScaleX;
          ls.scaleY = ls.tScaleY;
          ls.dRot = ls.tDRot;
          ls.opMul = 0;
        } else if (pKind === 'zoom') {
          ls.dx = ls.tDx;
          ls.dy = ls.tDy;
          ls.scaleX = ls.tScaleX * 0.84;
          ls.scaleY = ls.tScaleY * 0.84;
          ls.dRot = ls.tDRot;
          ls.opMul = 0;
        }
      }
    },
    []
  );

  const runPreviewSteps = (owner: Layer, activeState: boolean) => {
    const steps = owner.interaction?.steps ?? [];
    for (const st of steps) {
      const exec = () => {
        const targetId = st.targetLayerId === 'self' ? owner.id : st.targetLayerId;
        const targetPhys = ensurePhys(targetId);
        if (st.action === 'toggle-play') {
          rangeEndRef.current = null;
          setIsPlaying((p) => !p);
        } else if (st.action === 'play-range') {
          timeRef.current = st.fromTime;
          setCurrentTime(st.fromTime);
          rangeEndRef.current = st.toTime;
          isPlayingRef.current = true;
          setIsPlaying(true);
        } else if (st.action === 'open-url' && st.url) {
          window.open(st.url, '_blank');
        } else if (st.action === 'switch-page' && st.targetPageId) {
          applyMagicMoveToPage(st.targetPageId, st.pageTransition, st.pageTransitionDuration);
        } else if (st.action === 'show') {
          targetPhys.tOpMul = 1;
          targetPhys.tScaleX = 1;
          targetPhys.tScaleY = 1;
        } else if (st.action === 'hide') {
          targetPhys.tOpMul = 0;
          targetPhys.tScaleX = 0.85;
          targetPhys.tScaleY = 0.85;
        } else if (st.action === 'toggle-visibility') {
          const showing = targetPhys.tOpMul < 0.5;
          targetPhys.tOpMul = showing ? 1 : 0;
          targetPhys.tScaleX = showing ? 1 : 0.85;
          targetPhys.tScaleY = showing ? 1 : 0.85;
        } else if (st.action === 'transform') {
          if (activeState) {
            targetPhys.tDx = st.deltaX ?? 0;
            targetPhys.tDy = st.deltaY ?? 0;
            targetPhys.tScaleX = st.deltaScaleX ?? st.deltaScale ?? 1;
            targetPhys.tScaleY = st.deltaScaleY ?? st.deltaScale ?? 1;
            targetPhys.tDRot = st.deltaRotation ?? 0;
            targetPhys.tOpMul = st.targetOpacity ?? 1;
            targetPhys.tDBlur = st.deltaBlur ?? 0;
            targetPhys.tDRefraction = st.deltaRefraction ?? 0;
            targetPhys.tDGlow = st.deltaGlow ?? 0;
            targetPhys.tDCornerRadius = st.deltaCornerRadius ?? 0;
            if (st.changeCornerRadius) {
              targetPhys.targetCornerRadius = st.targetCornerRadius ?? 24;
              targetPhys.tCrMix = 1;
            }
            if (st.changeColor) {
              targetPhys.targetColor = st.targetColor || '#ec4899';
              targetPhys.tColorMix = 1;
            }
          } else {
            targetPhys.tDx = 0;
            targetPhys.tDy = 0;
            targetPhys.tScaleX = 1;
            targetPhys.tScaleY = 1;
            targetPhys.tDRot = 0;
            targetPhys.tOpMul = 1;
            targetPhys.tDBlur = 0;
            targetPhys.tDRefraction = 0;
            targetPhys.tDGlow = 0;
            targetPhys.tDCornerRadius = 0;
            targetPhys.tCrMix = 0;
            targetPhys.tColorMix = 0;
          }
        }
      };
      if (st.delay > 0.005) setTimeout(exec, st.delay * 1000);
      else exec();
    }
  };

  const handlePreviewPointerDown = (nx: number, ny: number) => {
    const owner = hitTestPreview(nx, ny);
    if (!owner) return;
    const st = ensurePhys(owner.id);
    const ia = owner.interaction;
    if (ia.trigger === 'drag') {
      previewDragRef.current = {
        id: owner.id,
        axis: ia.dragAxis,
        springBack: ia.dragSpringBack,
        bounded: !!ia.dragBounded,
        limitX: ia.dragLimitX ?? 0.25,
        limitY: ia.dragLimitY ?? 0.25,
        startX: nx,
        startY: ny,
        baseDx: st.dragDx,
        baseDy: st.dragDy,
      };
    } else if (ia.trigger === 'click') {
      st.toggled = !st.toggled;
      runPreviewSteps(owner, st.toggled);
    }
  };

  const handlePreviewPointerMove = (nx: number, ny: number) => {
    previewPointerRef.current = { x: nx, y: ny, active: true };
    if (previewDragRef.current) {
      const d = previewDragRef.current;
      const st = ensurePhys(d.id);
      if (d.axis !== 'y') {
        let nextDx = d.baseDx + (nx - d.startX);
        if (d.bounded) nextDx = Math.max(-d.limitX, Math.min(d.limitX, nextDx));
        st.dragDx = nextDx;
      }
      if (d.axis !== 'x') {
        let nextDy = d.baseDy + (ny - d.startY);
        if (d.bounded) nextDy = Math.max(-d.limitY, Math.min(d.limitY, nextDy));
        st.dragDy = nextDy;
      }
      return;
    }
    const owner = hitTestPreview(nx, ny);
    for (const l of sceneRef.current.layers) {
      if (l.interaction.trigger === 'hover') {
        const nowH = !!(owner && owner.id === l.id);
        const st = ensurePhys(l.id);
        if (nowH !== st.hovered) {
          st.hovered = nowH;
          runPreviewSteps(l, nowH);
        }
      }
    }
  };

  const handlePreviewPointerUp = () => {
    if (previewDragRef.current) {
      const d = previewDragRef.current;
      if (d.springBack) {
        const st = ensurePhys(d.id);
        st.dragDx = 0;
        st.dragDy = 0;
      }
      previewDragRef.current = null;
    }
  };

  const pushHistorySnapshot = useCallback(() => {
    const snap = structuredClone(sceneRef.current);
    setPast((p) => [...p.slice(-39), snap]);
    setFuture([]);
    lastGestureHistoryRef.current = Date.now();
  }, []);

  const commitScene = useCallback((updater: (prev: SceneState) => SceneState, saveHistory = true) => {
    setScene((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      if (saveHistory) {
        setPast((p) => [...p.slice(-39), structuredClone(prev)]);
        setFuture([]);
      }
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = structuredClone(p[p.length - 1]);
      setFuture((f) => [structuredClone(sceneRef.current), ...f.slice(0, 39)]);
      previewPhysRef.current = {};
      rendererRef.current?.pruneUnusedResources(previous);
      setScene(previous);
      setPreviewPageId(previous.activePageId);
      setSelectedId((cur) => (cur && previous.layers.some((l) => l.id === cur) ? cur : previous.layers[0]?.id ?? null));
      return p.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = structuredClone(f[0]);
      setPast((p) => [...p.slice(-39), structuredClone(sceneRef.current)]);
      previewPhysRef.current = {};
      rendererRef.current?.pruneUnusedResources(next);
      setScene(next);
      setPreviewPageId(next.activePageId);
      setSelectedId((cur) => (cur && next.layers.some((l) => l.id === cur) ? cur : next.layers[0]?.id ?? null));
      return f.slice(1);
    });
  }, []);

  const updateLayer = useCallback(
    (id: string, patch: Partial<Layer>, saveHistory = false) => {
      const t = +timeRef.current.toFixed(2);
      const isAutoKey = autoKeyRef.current;

      // Record 1 undo entry for discrete property edits (e.g. parentId, material, interaction)
      // or at the start of a new continuous slider gesture (>450ms since last gesture start).
      let shouldRecord = saveHistory;
      if (!shouldRecord) {
        const nowMs = Date.now();
        const isDiscrete = Object.entries(patch).some(
          ([k, v]) => typeof v !== 'number' && k !== 'customPoints'
        );
        if (isDiscrete || nowMs - lastGestureHistoryRef.current > 450) {
          shouldRecord = true;
          lastGestureHistoryRef.current = nowMs;
        }
      }

      commitScene((prev) => {
        const targetOrig = prev.layers.find((l) => l.id === id);
        if (!targetOrig) return prev;

        let parentBaseDx = 0;
        let parentBaseDy = 0;
        let parentBaseDRot = 0;
        let parentBaseScaleX = 1;
        let parentBaseScaleY = 1;

        const nextLayers = prev.layers.map((layer) => {
          if (layer.id !== id) return layer;
          const nextKfs = { ...layer.keyframes };
          const basePatch: Record<string, unknown> = { ...patch };
          let kfChanged = false;

          for (const [k, v] of Object.entries(patch)) {
            if (typeof v === 'number' && ANIMATABLE_KEYS.has(k)) {
              const prop = k as AnimatableProp;
              const track = nextKfs[prop] ?? [];
              const shouldWriteKf = track.length > 0 || isAutoKey;

              if (shouldWriteKf) {
                kfChanged = true;
                const updatedTrack = [...track];
                if (updatedTrack.length === 0 && t > 0.04) {
                  const origVal = (layer as unknown as Record<string, number>)[prop] ?? v;
                  updatedTrack.push({
                    id: nextId('kf'),
                    time: 0,
                    value: origVal,
                    easing: 'easeInOut',
                  });
                }
                const existingIdx = updatedTrack.findIndex((kf) => Math.abs(kf.time - t) < 0.05);
                if (existingIdx >= 0) {
                  updatedTrack[existingIdx] = { ...updatedTrack[existingIdx], value: v };
                } else {
                  updatedTrack.push({
                    id: nextId('kf'),
                    time: t,
                    value: v,
                    easing: 'easeInOut',
                  });
                }
                updatedTrack.sort((a, b) => a.time - b.time);
                nextKfs[prop] = updatedTrack;
                delete basePatch[prop];
              }
            }
          }

          if (typeof basePatch.x === 'number') parentBaseDx = basePatch.x - layer.x;
          if (typeof basePatch.y === 'number') parentBaseDy = basePatch.y - layer.y;
          if (typeof basePatch.rotation === 'number') parentBaseDRot = basePatch.rotation - layer.rotation;
          if (typeof basePatch.width === 'number') parentBaseScaleX = basePatch.width / Math.max(1, layer.width);
          if (typeof basePatch.height === 'number') parentBaseScaleY = basePatch.height / Math.max(1, layer.height);

          return {
            ...layer,
            ...basePatch,
            ...(kfChanged ? { keyframes: nextKfs } : {}),
          } as Layer;
        });

        const hasParentMove =
          Math.abs(parentBaseDx) > 1e-6 ||
          Math.abs(parentBaseDy) > 1e-6 ||
          Math.abs(parentBaseDRot) > 1e-6 ||
          Math.abs(parentBaseScaleX - 1) > 1e-5 ||
          Math.abs(parentBaseScaleY - 1) > 1e-5;

        if (!hasParentMove) return { ...prev, layers: nextLayers };

        const descendants = new Set<string>();
        let added = true;
        while (added) {
          added = false;
          for (const l of nextLayers) {
            if (
              l.parentId &&
              (l.parentId === id || descendants.has(l.parentId)) &&
              !descendants.has(l.id) &&
              l.id !== id
            ) {
              descendants.add(l.id);
              added = true;
            }
          }
        }

        if (descendants.size === 0) return { ...prev, layers: nextLayers };

        const rotRad = (parentBaseDRot * Math.PI) / 180;
        const avgScale = (parentBaseScaleX + parentBaseScaleY) * 0.5;

        const propagated = nextLayers.map((l) => {
          if (!descendants.has(l.id)) return l;
          const relPxX = (l.x - targetOrig.x) * prev.width * parentBaseScaleX;
          const relPxY = (l.y - targetOrig.y) * prev.height * parentBaseScaleY;
          const rx = relPxX * Math.cos(rotRad) - relPxY * Math.sin(rotRad);
          const ry = relPxX * Math.sin(rotRad) + relPxY * Math.cos(rotRad);
          const nx = targetOrig.x + parentBaseDx + rx / prev.width;
          const ny = targetOrig.y + parentBaseDy + ry / prev.height;

          return {
            ...l,
            x: nx,
            y: ny,
            width: Math.max(8, l.width * parentBaseScaleX),
            height: Math.max(8, l.height * parentBaseScaleY),
            rotation: l.rotation + parentBaseDRot,
            ...(l.type === 'text' ? { fontSize: Math.max(8, Math.round(l.fontSize * avgScale)) } : {}),
          } as Layer;
        });

        return { ...prev, layers: propagated };
      }, shouldRecord);
    },
    [commitScene]
  );

  const handleToggleKeyframe = useCallback(
    (layerId: string, prop: AnimatableProp, currentVal: number) => {
      setIsPlaying(false);
      const t = +timeRef.current.toFixed(2);
      commitScene((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId) return layer;
          const track = layer.keyframes[prop] ?? [];
          const idx = track.findIndex((k) => Math.abs(k.time - t) < 0.05);
          let nextTrack: Keyframe[];
          if (idx >= 0) {
            nextTrack = track.filter((_, i) => i !== idx);
          } else {
            nextTrack = [...track];
            if (nextTrack.length === 0 && t > 0.04) {
              const baseVal = (layer as unknown as Record<string, number>)[prop] ?? currentVal;
              nextTrack.push({
                id: nextId('kf'),
                time: 0,
                value: baseVal,
                easing: 'easeInOut',
              });
            }
            nextTrack.push({
              id: nextId('kf'),
              time: t,
              value: currentVal,
              easing: 'easeInOut',
            });
            nextTrack.sort((a, b) => a.time - b.time);
          }
          return {
            ...layer,
            keyframes: {
              ...layer.keyframes,
              [prop]: nextTrack,
            },
          };
        }),
      }));
    },
    [commitScene]
  );

  const handleAddQuickKeyframe = useCallback(
    (layerId: string) => {
      setIsPlaying(false);
      const t = +timeRef.current.toFixed(2);
      commitScene((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId) return layer;
          const ev = evaluateLayerAtTime(layer, t, prev.duration, false);
          const nextKfs = { ...layer.keyframes };
          const quickProps: Array<'x' | 'y' | 'width' | 'height' | 'rotation'> = [
            'x',
            'y',
            'width',
            'height',
            'rotation',
          ];
          quickProps.forEach((prop) => {
            const val = ev[prop];
            const track = [...(nextKfs[prop] ?? [])];
            if (track.length === 0 && t > 0.04) {
              track.push({
                id: nextId('kf'),
                time: 0,
                value: layer[prop],
                easing: 'easeInOut',
              });
            }
            const idx = track.findIndex((k) => Math.abs(k.time - t) < 0.05);
            if (idx >= 0) {
              track[idx] = { ...track[idx], value: val };
            } else {
              track.push({ id: nextId('kf'), time: t, value: val, easing: 'spring' });
            }
            track.sort((a, b) => a.time - b.time);
            nextKfs[prop] = track;
          });
          return { ...layer, keyframes: nextKfs };
        }),
      }));
    },
    [commitScene]
  );

  const handleUpdateKeyframe = useCallback(
    (layerId: string, prop: AnimatableProp, kfId: string, patch: Partial<Keyframe>) => {
      commitScene(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((layer) => {
            if (layer.id !== layerId) return layer;
            const track = layer.keyframes[prop] ?? [];
            return {
              ...layer,
              keyframes: {
                ...layer.keyframes,
                [prop]: track
                  .map((k) => (k.id === kfId ? { ...k, ...patch } : k))
                  .sort((a, b) => a.time - b.time),
              },
            };
          }),
        }),
        false
      );
    },
    [commitScene]
  );

  const handleDeleteKeyframe = useCallback(
    (layerId: string, prop: AnimatableProp, kfId: string) => {
      commitScene((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId) return layer;
          const track = layer.keyframes[prop] ?? [];
          return {
            ...layer,
            keyframes: {
              ...layer.keyframes,
              [prop]: track.filter((k) => k.id !== kfId),
            },
          };
        }),
      }));
    },
    [commitScene]
  );

  // Project Save / Load (.liquid.json)
  const handleSaveProject = useCallback(() => {
    const json = JSON.stringify(sceneRef.current, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = (sceneRef.current.name || 'project').toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-');
    a.download = `${slug}.liquid.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, []);

  const handleLoadProjectFile = useCallback(
    (jsonText: string) => {
      try {
        let parsed: unknown;
        try {
          parsed = JSON.parse(jsonText);
        } catch (syntaxErr) {
          showNotice(
            'error',
            `Битый JSON в файле проекта: ${syntaxErr instanceof Error ? syntaxErr.message : String(syntaxErr)}`
          );
          return;
        }
        const validated = validateAndNormalizeScene(parsed);
        if (!validated.ok) {
          showNotice('error', validated.error);
          return;
        }
        const normalized = validated.scene;
        previewPhysRef.current = {};
        rendererRef.current?.resetSceneResources(normalized);
        commitScene(() => normalized);
        setPreviewPageId(normalized.activePageId);
        setSelectedId(normalized.layers[0]?.id ?? null);
        timeRef.current = 0;
        setCurrentTime(0);
        if (validated.warnings.length > 0) {
          showNotice(
            'warn',
            `Проект загружен с автоисправлениями (${validated.warnings.length}): ${validated.warnings[0]}`
          );
        } else {
          showNotice('info', `Проект «${normalized.name}» загружен (${normalized.layers.length} слоёв).`, 3500);
        }
      } catch (err) {
        showNotice('error', `Ошибка чтения проекта: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [commitScene, showNotice]
  );

  // Audio upload
  const handleUploadAudio = useCallback(async (file: File) => {
    try {
      const data = await audioRef.current.loadFile(file);
      setAudioTrack(data);
      showNotice(
        'info',
        `Аудио «${data.name}» загружено (${data.duration.toFixed(1)}s, битов: ${data.beatMarkers.length}).`,
        4500
      );
      if (isPlayingRef.current) {
        audioRef.current.playFrom(timeRef.current);
      }
    } catch (err) {
      showNotice('error', `Ошибка декодирования аудио: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [showNotice]);

  const handleSetAudioVolume = useCallback((vol: number) => {
    audioRef.current.setVolume(vol);
  }, []);

  const handleClearAudio = useCallback(() => {
    audioRef.current.clear();
    setAudioTrack(null);
  }, []);

  // Layer / Group creation
  const handleCreateGroup = useCallback(() => {
    const idx = sceneRef.current.groups.length;
    const name = prompt('Название нового окна / группы:', `Окно ${idx + 1}`);
    if (!name) return;
    const grp = createLayerGroup(name, GROUP_COLORS[idx % GROUP_COLORS.length]);
    commitScene((prev) => ({ ...prev, groups: [...prev.groups, grp] }));
  }, [commitScene]);

  const handleInsertSiteBlock = useCallback(
    (block: SiteBlockTemplate) => {
      const { group, layers } = block.build();
      previewPhysRef.current = {};
      commitScene((prev) => ({
        ...prev,
        groups: [...prev.groups, group],
        layers: [...prev.layers, ...layers],
      }));
      setSelectedId(layers[0]?.id ?? null);
    },
    [commitScene]
  );

  const handleAddShape = useCallback(
    (kind: ShapeKind) => {
      const shape = createDefaultShape(kind, sceneRef.current.layers.length + 1);
      shape.x = 0.5 + (Math.random() - 0.5) * 0.1;
      shape.y = 0.5 + (Math.random() - 0.5) * 0.1;
      commitScene((prev) => ({ ...prev, layers: [...prev.layers, shape] }));
      setSelectedId(shape.id);
    },
    [commitScene]
  );

  const handleAddText = useCallback(() => {
    const txt = createDefaultText(sceneRef.current.layers.length + 1);
    commitScene((prev) => ({ ...prev, layers: [...prev.layers, txt] }));
    setSelectedId(txt.id);
  }, [commitScene]);

  const handleAddImage = useCallback(
    (src: string, name: string) => {
      const img = createImageLayer(src, name);
      commitScene((prev) => ({ ...prev, layers: [...prev.layers, img] }));
      setSelectedId(img.id);
    },
    [commitScene]
  );

  const handleAddVideo = useCallback(
    (src: string, name: string) => {
      const vid = createVideoLayer(src, name);
      commitScene((prev) => ({ ...prev, layers: [...prev.layers, vid] }));
      setSelectedId(vid.id);
    },
    [commitScene]
  );

  const handleAddSvg = useCallback(
    (svgDataUrl: string, name: string) => {
      const svg = createSvgLayer(svgDataUrl, name);
      commitScene((prev) => ({ ...prev, layers: [...prev.layers, svg] }));
      setSelectedId(svg.id);
    },
    [commitScene]
  );

  const handleDuplicate = useCallback(
    (id: string) => {
      const orig = sceneRef.current.layers.find((l) => l.id === id);
      if (!orig) return;
      const copy: Layer = {
        ...structuredClone(orig),
        id: nextId(orig.type),
        name: `${orig.name} Copy`,
        x: Math.min(0.95, orig.x + 0.05),
        y: Math.min(0.95, orig.y + 0.05),
      };
      commitScene((prev) => ({ ...prev, layers: [...prev.layers, copy] }));
      setSelectedId(copy.id);
    },
    [commitScene]
  );

  const handleDelete = useCallback(
    (id: string) => {
      commitScene((prev) => {
        const next: SceneState = {
          ...prev,
          layers: prev.layers
            .filter((l) => l.id !== id)
            .map((l) => (l.parentId === id ? { ...l, parentId: null } : l)),
        };
        rendererRef.current?.pruneUnusedResources(next);
        return next;
      });
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [commitScene]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl+K / Cmd+K opens Command Palette from anywhere
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        rangeEndRef.current = null;
        setIsPlaying((p) => {
          if (p) setCurrentTime(timeRef.current);
          return !p;
        });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (selectedId) handleDuplicate(selectedId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveProject();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId) handleDelete(selectedId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, handleUndo, handleRedo, handleDuplicate, handleDelete, handleSaveProject]);

  const handleExportPNG = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const off = document.createElement('canvas');
    renderer.renderToCanvas(off, sceneRef.current, timeRef.current, 1, undefined, audioRef.current.getEnergyAt(timeRef.current));
    const slug = sceneRef.current.name.toLowerCase().replace(/\s+/g, '-') || 'liquid-studio';
    exportCanvasPNG(off, `${slug}.png`);
  }, []);

  const handleExportVideo = useCallback(async () => {
    const renderer = rendererRef.current;
    if (!renderer || isExportingVideo) return;
    const wasPlaying = isPlayingRef.current;
    setIsPlaying(false);
    setIsExportingVideo(true);
    setExportProgress(0);

    try {
      const off = document.createElement('canvas');
      const curScene = sceneRef.current;
      await exportSceneMP4(
        off,
        curScene.width,
        curScene.height,
        curScene.duration,
        curScene.fps,
        async (t) => {
          await renderer.seekVideosExact(curScene, t);
          const energy = audioRef.current.getEnergyAt(t);
          renderer.renderToCanvas(off, curScene, t, 1, undefined, energy);
        },
        (pct) => setExportProgress(pct),
        `${curScene.name.toLowerCase().replace(/\s+/g, '-') || 'liquid-studio'}.mp4`,
        audioRef.current.getAudioBuffer(),
        (msg) => showNotice('warn', msg, 9000)
      );
    } catch (err) {
      showNotice('error', `Ошибка экспорта MP4: ${err instanceof Error ? err.message : String(err)}`, 10000);
    } finally {
      setIsExportingVideo(false);
      setExportProgress(0);
      if (wasPlaying) setIsPlaying(true);
    }
  }, [isExportingVideo, showNotice]);

  const handleLoadPreset = useCallback(
    (presetId: string) => {
      const preset = SCENE_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const next = normalizeScene(preset.create());
      rendererRef.current?.resetSceneResources(next);
      previewPhysRef.current = {};
      rangeEndRef.current = null;
      commitScene(() => next);
      setPreviewPageId(next.activePageId);
      setSelectedId(next.layers.find((l) => l.type === 'shape')?.id ?? next.layers[0]?.id ?? null);
      timeRef.current = 0;
      setCurrentTime(0);
      setIsPlaying(true);
    },
    [commitScene]
  );

  // Pages / Artboards & Magic Move
  const syncActivePageSnapshot = useCallback(() => {
    commitScene(
      (prev) => {
        const snaps = capturePageSnapshots(prev.layers);
        const pages = (prev.pages ?? []).map((p) =>
          p.id === prev.activePageId ? { ...p, snapshots: snaps } : p
        );
        return { ...prev, pages };
      },
      false
    );
  }, [commitScene]);

  const handleUpdatePageTransition = useCallback(
    (pageId: string, patch: Partial<Pick<ScenePage, 'transitionKind' | 'transitionDuration'>>) => {
      commitScene(
        (prev) => ({
          ...prev,
          pages: (prev.pages ?? []).map((p) => (p.id === pageId ? { ...p, ...patch } : p)),
        }),
        false
      );
    },
    [commitScene]
  );

  const handleAddPage = useCallback(() => {
    commitScene((prev) => {
      const snaps = capturePageSnapshots(prev.layers);
      const updatedPages: ScenePage[] = (prev.pages ?? []).map((p) =>
        p.id === prev.activePageId ? { ...p, snapshots: snaps } : p
      );
      const newPage: ScenePage = {
        id: nextId('page'),
        name: `Экран ${updatedPages.length + 1}`,
        snapshots: snaps,
      };
      setPreviewPageId(newPage.id);
      return {
        ...prev,
        pages: [...updatedPages, newPage],
        activePageId: newPage.id,
      };
    });
  }, [commitScene]);

  const handleSwitchPage = useCallback(
    (targetPageId: string) => {
      if (previewModeRef.current) {
        applyMagicMoveToPage(targetPageId);
        return;
      }
      commitScene((prev) => {
        if (targetPageId === prev.activePageId) return prev;
        const curSnaps = capturePageSnapshots(prev.layers);
        const updatedPages = (prev.pages ?? []).map((p) =>
          p.id === prev.activePageId ? { ...p, snapshots: curSnaps } : p
        );
        const target = updatedPages.find((p) => p.id === targetPageId);
        if (!target) return prev;
        const nextLayers = prev.layers.map((l) => {
          const snap = target.snapshots?.[l.id];
          if (!snap) return l;
          return {
            ...l,
            x: snap.x,
            y: snap.y,
            width: snap.width,
            height: snap.height,
            rotation: snap.rotation,
            tiltX: snap.tiltX,
            tiltY: snap.tiltY,
            opacity: snap.opacity,
            visible: snap.visible,
            ...(typeof snap.cornerRadius === 'number' &&
            (l.type === 'shape' || l.type === 'image' || l.type === 'video')
              ? { cornerRadius: snap.cornerRadius }
              : {}),
          } as Layer;
        });
        setPreviewPageId(targetPageId);
        return {
          ...prev,
          layers: nextLayers,
          pages: updatedPages,
          activePageId: targetPageId,
        };
      });
    },
    [commitScene, applyMagicMoveToPage]
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      commitScene((prev) => {
        if (!prev.pages || prev.pages.length <= 1) return prev;
        const remaining = prev.pages.filter((p) => p.id !== pageId);
        if (prev.activePageId !== pageId) {
          return { ...prev, pages: remaining };
        }
        const fallback = remaining[0];
        const nextLayers = prev.layers.map((l) => {
          const snap = fallback.snapshots?.[l.id];
          if (!snap) return l;
          return {
            ...l,
            x: snap.x,
            y: snap.y,
            width: snap.width,
            height: snap.height,
            rotation: snap.rotation,
            tiltX: snap.tiltX,
            tiltY: snap.tiltY,
            opacity: snap.opacity,
            visible: snap.visible,
            ...(typeof snap.cornerRadius === 'number' &&
            (l.type === 'shape' || l.type === 'image' || l.type === 'video')
              ? { cornerRadius: snap.cornerRadius }
              : {}),
          } as Layer;
        });
        setPreviewPageId(fallback.id);
        return {
          ...prev,
          layers: nextLayers,
          pages: remaining,
          activePageId: fallback.id,
        };
      });
    },
    [commitScene]
  );

  const handleTogglePreview = useCallback(() => {
    previewPhysRef.current = {};
    rangeEndRef.current = null;
    if (!previewModeRef.current) {
      syncActivePageSnapshot();
      setPreviewPageId(sceneRef.current.activePageId);
    }
    setPreviewMode((m) => !m);
  }, [syncActivePageSnapshot]);

  const handleUpdateCamera = useCallback(
    (patch: Partial<CameraState>) => {
      commitScene(
        (prev) => ({
          ...prev,
          camera: { ...DEFAULT_CAMERA, ...(prev.camera ?? {}), ...patch },
        }),
        false
      );
    },
    [commitScene]
  );

  const handleUpdateCustomPoints = useCallback(
    (layerId: string, pts: Array<[number, number]>) => {
      updateLayer(layerId, { customPoints: pts } as Partial<Layer>, false);
    },
    [updateLayer]
  );

  const handleUpdateSiteConfig = useCallback(
    (patch: Partial<SiteExportConfig>) => {
      commitScene(
        (prev) => ({
          ...prev,
          siteConfig: { ...DEFAULT_SITE_CONFIG, ...(prev.siteConfig ?? {}), ...patch },
        }),
        false
      );
    },
    [commitScene]
  );

  const selectedLayer = scene.layers.find((l) => l.id === selectedId) ?? null;

  const paletteCommands: CommandItem[] = [
    {
      id: 'add-text-media',
      categoryRu: 'Создать',
      categoryEn: 'Add',
      labelRu: 'Текст с заливкой фото/видео (Text Media Mask)',
      labelEn: 'Add Text with Photo/Video Media Mask',
      keywords: 'text media mask video photo буквы маска видео фото',
      run: () => {
        const txt = createDefaultText(sceneRef.current.layers.length + 1);
        txt.name = 'Media Mask Text';
        txt.text = 'LIQUID';
        txt.fontSize = 190;
        txt.material = 'media-mask';
        commitScene((prev) => ({ ...prev, layers: [...prev.layers, txt] }));
        setSelectedId(txt.id);
      },
    },
    {
      id: 'add-text',
      categoryRu: 'Создать',
      categoryEn: 'Add',
      labelRu: 'Добавить текст',
      labelEn: 'Add Text Layer',
      keywords: 'text typography шрифт',
      run: handleAddText,
    },
    {
      id: 'add-squircle',
      categoryRu: 'Создать',
      categoryEn: 'Add',
      labelRu: 'Добавить Liquid Glass Squircle',
      labelEn: 'Add Liquid Glass Squircle',
      keywords: 'shape glass стекло квадрат',
      run: () => handleAddShape('squircle'),
    },
    {
      id: 'add-circle',
      categoryRu: 'Создать',
      categoryEn: 'Add',
      labelRu: 'Добавить круг / сферу',
      labelEn: 'Add Circle / Orb',
      keywords: 'circle sphere metaball',
      run: () => handleAddShape('circle'),
    },
    {
      id: 'add-blob',
      categoryRu: 'Создать',
      categoryEn: 'Add',
      labelRu: 'Добавить живой Блоб',
      labelEn: 'Add Animated Blob',
      keywords: 'blob liquid',
      run: () => handleAddShape('blob'),
    },
    {
      id: 'add-pen',
      categoryRu: 'Создать',
      categoryEn: 'Add',
      labelRu: 'Добавить свободную форму (Pen Tool)',
      labelEn: 'Add Freeform Polygon (Pen Tool)',
      keywords: 'pen custom poly polygon vector точки',
      run: () => handleAddShape('custom-poly'),
    },
    {
      id: 'add-page',
      categoryRu: 'Экраны',
      categoryEn: 'Pages',
      labelRu: 'Добавить новый экран (Magic Move)',
      labelEn: 'Add New Screen (Magic Move)',
      keywords: 'page screen artboard magic move',
      run: handleAddPage,
    },
    {
      id: 'add-group',
      categoryRu: 'Слои',
      categoryEn: 'Layers',
      labelRu: 'Создать окно-группу слоёв',
      labelEn: 'Create Layer Group / Window',
      keywords: 'group folder window папка',
      run: handleCreateGroup,
    },
    ...(selectedLayer?.type === 'shape'
      ? [
          {
            id: 'preset-liquid-glass',
            categoryRu: 'Стекло',
            categoryEn: 'Glass',
            labelRu: 'Пресет: Liquid Glass (для выбранной фигуры)',
            labelEn: 'Apply Preset: Liquid Glass',
            keywords: 'glass refraction preset стекло преломление',
            run: () =>
              updateLayer(
                selectedLayer.id,
                { material: 'liquid-glass', blur: 12, refraction: 75, chromatic: 48, thickness: 68, specular: 90, tintOpacity: 0.14, mergeGroup: 0 },
                true
              ),
          },
          {
            id: 'preset-frosted',
            categoryRu: 'Стекло',
            categoryEn: 'Glass',
            labelRu: 'Пресет: Frosted (матовое стекло)',
            labelEn: 'Apply Preset: Frosted Glass',
            keywords: 'frosted blur matte блюр',
            run: () =>
              updateLayer(
                selectedLayer.id,
                { material: 'frosted', blur: 24, refraction: 0, chromatic: 12, specular: 65, tintOpacity: 0.24, mergeGroup: 0 },
                true
              ),
          },
          {
            id: 'preset-metaball',
            categoryRu: 'Стекло',
            categoryEn: 'Glass',
            labelRu: 'Пресет: Metaball (слипание G1)',
            labelEn: 'Apply Preset: Metaball (G1 Merge)',
            keywords: 'metaball gooey merge слипание',
            run: () =>
              updateLayer(
                selectedLayer.id,
                { material: 'liquid-glass', blur: 12, refraction: 78, chromatic: 46, thickness: 70, specular: 92, tintOpacity: 0.14, mergeGroup: 1, mergeStrength: 95 },
                true
              ),
          },
          {
            id: 'shape-media-mask',
            categoryRu: 'Маска',
            categoryEn: 'Mask',
            labelRu: 'Включить Media Mask на выбранной фигуре',
            labelEn: 'Switch Selected Shape to Media Mask',
            keywords: 'media mask photo video clipping',
            run: () => updateLayer(selectedLayer.id, { material: 'media-mask' }, true),
          },
        ]
      : []),
    ...(selectedLayer?.type === 'text'
      ? [
          {
            id: 'text-media-mask',
            categoryRu: 'Текст',
            categoryEn: 'Text',
            labelRu: 'Залить выбранный текст фото/видео (Media Mask)',
            labelEn: 'Switch Selected Text to Photo/Video Media Mask',
            keywords: 'media mask video photo clipping text буквы',
            run: () => updateLayer(selectedLayer.id, { material: 'media-mask' }, true),
          },
          {
            id: 'text-liquid-glass',
            categoryRu: 'Текст',
            categoryEn: 'Text',
            labelRu: 'Сделать выбранный текст Liquid Glass',
            labelEn: 'Switch Selected Text to Liquid Glass',
            keywords: 'glass text стекло',
            run: () => updateLayer(selectedLayer.id, { material: 'liquid-glass' }, true),
          },
        ]
      : []),
    {
      id: 'toggle-play',
      categoryRu: 'Таймлайн',
      categoryEn: 'Timeline',
      labelRu: isPlaying ? 'Пауза' : 'Воспроизвести',
      labelEn: isPlaying ? 'Pause Timeline' : 'Play Timeline',
      shortcut: 'Space',
      run: () => {
        rangeEndRef.current = null;
        setIsPlaying((p) => {
          if (p) setCurrentTime(timeRef.current);
          return !p;
        });
      },
    },
    {
      id: 'mode-site-builder',
      categoryRu: 'Режим',
      categoryEn: 'Mode',
      labelRu: mode === 'editor' ? 'Открыть Билдер сайтов' : 'Вернуться в Редактор',
      labelEn: mode === 'editor' ? 'Switch to Site Builder' : 'Switch to Motion Editor',
      keywords: 'site builder website editor',
      run: () => setMode((m) => (m === 'editor' ? 'site-builder' : 'editor')),
    },
    {
      id: 'toggle-preview',
      categoryRu: 'Режим',
      categoryEn: 'Mode',
      labelRu: previewMode ? 'Выйти из теста сайта' : 'Запустить Тест сайта (Live)',
      labelEn: previewMode ? 'Exit Live Site Preview' : 'Test Interactive Site Live',
      keywords: 'preview test site magic move',
      run: handleTogglePreview,
    },
    {
      id: 'export-mp4',
      categoryRu: 'Экспорт',
      categoryEn: 'Export',
      labelRu: 'Экспорт видео MP4 (H.264 + AAC)',
      labelEn: 'Export MP4 Video (H.264 + AAC)',
      keywords: 'mp4 video render export',
      run: handleExportVideo,
    },
    {
      id: 'export-site',
      categoryRu: 'Экспорт',
      categoryEn: 'Export',
      labelRu: 'Собрать сайт (HTML / React / ZIP)',
      labelEn: 'Export Interactive Site (HTML / React / ZIP)',
      keywords: 'html react zip website export',
      run: () => {
        syncActivePageSnapshot();
        setShowExportModal(true);
      },
    },
    {
      id: 'export-png',
      categoryRu: 'Экспорт',
      categoryEn: 'Export',
      labelRu: 'Сохранить кадр PNG',
      labelEn: 'Export PNG Frame',
      keywords: 'png screenshot image',
      run: handleExportPNG,
    },
    {
      id: 'save-project',
      categoryRu: 'Проект',
      categoryEn: 'Project',
      labelRu: 'Сохранить проект (.liquid.json)',
      labelEn: 'Save Project (.liquid.json)',
      shortcut: 'Ctrl+S',
      run: handleSaveProject,
    },
    {
      id: 'open-settings',
      categoryRu: 'Настройки',
      categoryEn: 'Settings',
      labelRu: 'Открыть настройки программы',
      labelEn: 'Open Settings',
      keywords: 'settings preferences language quality fps',
      run: () => setShowSettingsModal(true),
    },
    {
      id: 'toggle-lang',
      categoryRu: 'Настройки',
      categoryEn: 'Settings',
      labelRu: 'Переключить язык (RU ↔ EN)',
      labelEn: 'Toggle Language (EN ↔ RU)',
      keywords: 'language english russian язык',
      run: toggleLang,
    },
    {
      id: 'scale-50',
      categoryRu: 'Рендер',
      categoryEn: 'Render',
      labelRu: 'Качество превью: 50% (Быстро)',
      labelEn: 'Preview Quality: 50% (Fast)',
      keywords: 'performance lag scale fps',
      run: () => handleUpdateSettings({ previewScale: 0.5 }),
    },
    {
      id: 'scale-100',
      categoryRu: 'Рендер',
      categoryEn: 'Render',
      labelRu: 'Качество превью: 100% (Нативно)',
      labelEn: 'Preview Quality: 100% (Native)',
      keywords: 'quality scale full',
      run: () => handleUpdateSettings({ previewScale: 1 }),
    },
    {
      id: 'toggle-fps',
      categoryRu: 'Рендер',
      categoryEn: 'Render',
      labelRu: 'Показать / скрыть FPS-счётчик',
      labelEn: 'Toggle FPS Counter',
      keywords: 'fps performance counter',
      run: () => handleUpdateSettings({ showFps: !settings.showFps }),
    },
    {
      id: 'undo',
      categoryRu: 'Правка',
      categoryEn: 'Edit',
      labelRu: 'Отменить действие (Undo)',
      labelEn: 'Undo',
      shortcut: 'Ctrl+Z',
      run: handleUndo,
    },
    {
      id: 'redo',
      categoryRu: 'Правка',
      categoryEn: 'Edit',
      labelRu: 'Повторить действие (Redo)',
      labelEn: 'Redo',
      shortcut: 'Ctrl+Y',
      run: handleRedo,
    },
    ...SCENE_PRESETS.map((p) => ({
      id: `preset_${p.id}`,
      categoryRu: 'Шаблон',
      categoryEn: 'Preset',
      labelRu: `Загрузить заготовку: ${p.label}`,
      labelEn: `Load Preset: ${p.label}`,
      keywords: 'template preset scene шаблон',
      run: () => handleLoadPreset(p.id),
    })),
  ];

  if (webglError) {
    return (
      <div style={{ padding: 32, color: '#fca5a5', fontFamily: 'var(--font-mono)' }}>
        WebGL2 Error: {webglError}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <TopBar
        scene={scene}
        mode={mode}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        isExportingVideo={isExportingVideo}
        exportProgress={exportProgress}
        previewMode={previewMode}
        savedLabel={savedLabel}
        onChangeMode={setMode}
        onTogglePreviewMode={handleTogglePreview}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSaveProject={handleSaveProject}
        onLoadProjectFile={handleLoadProjectFile}
        onLoadPreset={handleLoadPreset}
        onChangeCanvasSize={(width, height) =>
          commitScene((prev) => ({ ...prev, width, height }))
        }
        onExportPNG={handleExportPNG}
        onExportVideo={handleExportVideo}
        onOpenCodeExport={() => {
          syncActivePageSnapshot();
          setShowExportModal(true);
        }}
        onOpenSettings={() => setShowSettingsModal(true)}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
      />

      {mode === 'site-builder' ? (
        <SiteBuilderPanel
          siteConfig={{ ...DEFAULT_SITE_CONFIG, ...(scene.siteConfig ?? {}) }}
          previewMode={previewMode}
          onUpdateSiteConfig={handleUpdateSiteConfig}
          onInsertBlock={handleInsertSiteBlock}
          onLoadSiteTemplate={handleLoadPreset}
          onTogglePreview={handleTogglePreview}
          onOpenExport={() => {
            syncActivePageSnapshot();
            setShowExportModal(true);
          }}
        />
      ) : (
        <LeftSidebar
          layers={scene.layers}
          groups={scene.groups ?? []}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onAddShape={handleAddShape}
          onAddText={handleAddText}
          onAddImage={handleAddImage}
          onAddVideo={handleAddVideo}
          onAddSvg={handleAddSvg}
          onCreateGroup={handleCreateGroup}
          onToggleGroupCollapse={(groupId) =>
            commitScene(
              (prev) => ({
                ...prev,
                groups: prev.groups.map((g) =>
                  g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
                ),
              }),
              false
            )
          }
          onToggleGroupVisible={(groupId) =>
            commitScene((prev) => ({
              ...prev,
              groups: prev.groups.map((g) =>
                g.id === groupId ? { ...g, visible: !g.visible } : g
              ),
            }))
          }
          onDeleteGroup={(groupId) =>
            commitScene((prev) => ({
              ...prev,
              groups: prev.groups.filter((g) => g.id !== groupId),
              layers: prev.layers.map((l) =>
                l.groupId === groupId ? { ...l, groupId: null } : l
              ),
            }))
          }
          onToggleVisible={(id) =>
            commitScene((prev) => ({
              ...prev,
              layers: prev.layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)),
            }))
          }
          onToggleLock={(id) =>
            commitScene((prev) => ({
              ...prev,
              layers: prev.layers.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)),
            }))
          }
          onDuplicate={handleDuplicate}
          onDelete={handleDelete}
        />
      )}

      <CanvasViewport
        scene={scene}
        currentTime={currentTime}
        timeRef={timeRef}
        isPlaying={isPlaying}
        selectedId={selectedId}
        previewMode={previewMode}
        pages={scene.pages ?? []}
        activePageId={previewMode ? previewPageId : scene.activePageId}
        viewportBg={settings.viewportBg}
        snapping={settings.snapping}
        showOutOfBounds={settings.showOutOfBounds}
        previewScale={settings.previewScale}
        showFps={settings.showFps}
        fpsDomRef={fpsDomRef}
        canvasRef={canvasRef}
        onChangePreviewScale={(previewScale) => handleUpdateSettings({ previewScale })}
        onToggleFps={() => handleUpdateSettings({ showFps: !settings.showFps })}
        onSelect={setSelectedId}
        onStartEdit={() => {
          setIsPlaying(false);
          setCurrentTime(timeRef.current);
          pushHistorySnapshot();
        }}
        onUpdateLayerTransform={(id, patch) => updateLayer(id, patch, false)}
        onUpdateCustomPoints={handleUpdateCustomPoints}
        onSwitchPage={handleSwitchPage}
        onAddPage={handleAddPage}
        onDeletePage={handleDeletePage}
        onUpdatePageTransition={handleUpdatePageTransition}
        onPreviewPointerDown={handlePreviewPointerDown}
        onPreviewPointerMove={handlePreviewPointerMove}
        onPreviewPointerUp={handlePreviewPointerUp}
      />

      <RightInspector
        scene={scene}
        selectedLayer={selectedLayer}
        currentTime={currentTime}
        onUpdateLayer={(id, patch) => updateLayer(id, patch, false)}
        onToggleKeyframe={handleToggleKeyframe}
        onUpdateBackground={(patch) =>
          commitScene(
            (prev) => ({ ...prev, background: { ...prev.background, ...patch } }),
            false
          )
        }
        onUpdateCamera={handleUpdateCamera}
        onUpdatePost={(patch) =>
          commitScene((prev) => ({ ...prev, post: { ...prev.post, ...patch } }), false)
        }
      />

      <Timeline
        layers={scene.layers}
        selectedLayerId={selectedId}
        currentTime={currentTime}
        duration={scene.duration}
        fps={scene.fps}
        isPlaying={isPlaying}
        autoKey={autoKey}
        audioTrack={audioTrack}
        onUploadAudio={handleUploadAudio}
        onClearAudio={handleClearAudio}
        onSetAudioVolume={handleSetAudioVolume}
        onToggleAutoKey={() => setAutoKey((a) => !a)}
        onSeek={(t) => {
          setIsPlaying(false);
          rangeEndRef.current = null;
          timeRef.current = t;
          setCurrentTime(t);
        }}
        onTogglePlay={() => {
          rangeEndRef.current = null;
          setIsPlaying((p) => {
            if (p) setCurrentTime(timeRef.current);
            return !p;
          });
        }}
        onChangeDuration={(duration) => commitScene((prev) => ({ ...prev, duration }))}
        onChangeFps={(fps) => commitScene((prev) => ({ ...prev, fps }))}
        onSelectLayer={setSelectedId}
        onUpdateLayerClip={(layerId, inTime, outTime) =>
          commitScene(
            (prev) => ({
              ...prev,
              layers: prev.layers.map((l) => (l.id === layerId ? { ...l, inTime, outTime } : l)),
            }),
            false
          )
        }
        onUpdateKeyframe={handleUpdateKeyframe}
        onDeleteKeyframe={handleDeleteKeyframe}
        onAddQuickKeyframe={handleAddQuickKeyframe}
        playheadDomRef={playheadDomRef}
        timecodeDomRef={timecodeDomRef}
        onStartEdit={() => {
          setIsPlaying(false);
          setCurrentTime(timeRef.current);
          pushHistorySnapshot();
        }}
      />

      {gpuInfo?.isSoftware && !dismissedSwWarn && (
        <div
          style={{
            position: 'fixed',
            top: 52,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 65,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '7px 12px',
            borderRadius: 7,
            background: 'rgba(120, 53, 15, 0.94)',
            border: '1px solid #f59e0b',
            color: '#fef3c7',
            fontSize: 11.5,
            boxShadow: '0 8px 28px rgba(0,0,0,0.45)',
            maxWidth: '90vw',
          }}
        >
          <span>
            ⚠️ Обнаружен программный WebGL-рендер ({gpuInfo.renderer}) — возможны лаги. Включите аппаратное ускорение GPU или понизьте качество превью в ⚙ Настройках.
          </span>
          <button
            className="btn btn-sm"
            style={{ background: 'rgba(0,0,0,0.28)', borderColor: 'rgba(254,243,199,0.35)', color: '#fef3c7' }}
            onClick={() => setDismissedSwWarn(true)}
          >
            ✕
          </button>
        </div>
      )}

      {notice && (
        <div
          style={{
            position: 'fixed',
            top: gpuInfo?.isSoftware && !dismissedSwWarn ? 94 : 52,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 70,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 14px',
            borderRadius: 7,
            background:
              notice.kind === 'error'
                ? 'rgba(127, 29, 29, 0.96)'
                : notice.kind === 'warn'
                  ? 'rgba(120, 53, 15, 0.96)'
                  : 'rgba(30, 58, 138, 0.96)',
            border: `1px solid ${notice.kind === 'error' ? '#ef4444' : notice.kind === 'warn' ? '#f59e0b' : '#3b82f6'}`,
            color: '#f8fafc',
            fontSize: 12,
            boxShadow: '0 10px 32px rgba(0,0,0,0.5)',
            maxWidth: '88vw',
          }}
        >
          <span>{notice.text}</span>
          <button
            className="btn btn-sm"
            style={{ background: 'rgba(0,0,0,0.25)', borderColor: 'rgba(255,255,255,0.25)', color: '#fff' }}
            onClick={() => setNotice(null)}
          >
            ✕
          </button>
        </div>
      )}

      {showExportModal && (
        <ExportModal
          scene={scene}
          onUpdateSiteConfig={handleUpdateSiteConfig}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          gpuInfo={gpuInfo}
          onUpdateSettings={handleUpdateSettings}
          onResetProject={handleResetProject}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showCommandPalette && (
        <CommandPaletteModal
          commands={paletteCommands}
          onClose={() => setShowCommandPalette(false)}
        />
      )}
    </div>
  );
};

export default App;
