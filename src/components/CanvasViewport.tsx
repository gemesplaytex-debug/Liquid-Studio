import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Plus, X } from 'lucide-react';
import { Layer, PageTransitionKind, ScenePage, SceneState } from '../types';
import { evaluateSceneLayers, getLayerCenterPx } from '../engine/easing';
import { useLang } from '../i18n';
import { ViewportBgStyle } from './SettingsModal';

interface CanvasViewportProps {
  scene: SceneState;
  currentTime: number;
  timeRef: React.RefObject<number>;
  isPlaying: boolean;
  selectedId: string | null;
  previewMode: boolean;
  pages: ScenePage[];
  activePageId: string;
  viewportBg: ViewportBgStyle;
  snapping: boolean;
  showOutOfBounds: boolean;
  previewScale: 0.5 | 0.75 | 1;
  showFps: boolean;
  fpsDomRef: React.RefObject<HTMLDivElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onChangePreviewScale: (scale: 0.5 | 0.75 | 1) => void;
  onToggleFps: () => void;
  onSelect: (id: string | null) => void;
  onStartEdit: () => void;
  onUpdateLayerTransform: (
    id: string,
    patch: Partial<Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation'>>
  ) => void;
  onUpdateCustomPoints: (layerId: string, pts: Array<[number, number]>) => void;
  onSwitchPage: (pageId: string) => void;
  onAddPage: () => void;
  onDeletePage: (pageId: string) => void;
  onUpdatePageTransition?: (
    pageId: string,
    patch: Partial<Pick<ScenePage, 'transitionKind' | 'transitionDuration'>>
  ) => void;
  onPreviewPointerDown: (normX: number, normY: number) => void;
  onPreviewPointerMove: (normX: number, normY: number) => void;
  onPreviewPointerUp: () => void;
}

type DragMode =
  | { type: 'move'; id: string; startClientX: number; startClientY: number; origX: number; origY: number }
  | {
      type: 'resize';
      id: string;
      corner: 'nw' | 'ne' | 'sw' | 'se';
      startClientX: number;
      startClientY: number;
      origW: number;
      origH: number;
    }
  | {
      type: 'rotate';
      id: string;
      centerX: number;
      centerY: number;
      startAngle: number;
      origRot: number;
    }
  | {
      type: 'vertex';
      id: string;
      index: number;
      startClientX: number;
      startClientY: number;
      origPts: Array<[number, number]>;
      layerW: number;
      layerH: number;
      layerRot: number;
    };

export const CanvasViewport: React.FC<CanvasViewportProps> = React.memo(({
  scene,
  currentTime,
  timeRef,
  isPlaying,
  selectedId,
  previewMode,
  pages,
  activePageId,
  viewportBg,
  snapping,
  showOutOfBounds,
  previewScale,
  showFps,
  fpsDomRef,
  canvasRef,
  onChangePreviewScale,
  onToggleFps,
  onSelect,
  onStartEdit,
  onUpdateLayerTransform,
  onUpdateCustomPoints,
  onSwitchPage,
  onAddPage,
  onDeletePage,
  onUpdatePageTransition,
  onPreviewPointerDown,
  onPreviewPointerMove,
  onPreviewPointerUp,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const { t } = useLang();
  const [fitScale, setFitScale] = useState(0.5);
  const [zoomMul, setZoomMul] = useState(1);
  const [drag, setDrag] = useState<DragMode | null>(null);
  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const recalc = () => {
      const pad = 64;
      const availW = Math.max(120, el.clientWidth - pad);
      const availH = Math.max(120, el.clientHeight - pad);
      const s = Math.min(availW / scene.width, availH / scene.height, 1);
      setFitScale(s);
    };
    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scene.width, scene.height]);

  const scale = fitScale * zoomMul;
  const displayW = scene.width * scale;
  const displayH = scene.height * scale;

  const evaluatedLayers = evaluateSceneLayers(scene, currentTime);
  const selectedLayer = evaluatedLayers.find((l) => l.id === selectedId) ?? null;

  const clientToNorm = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { nx: 0.5, ny: 0.5 };
    const rect = canvas.getBoundingClientRect();
    return {
      nx: (clientX - rect.left) / rect.width,
      ny: (clientY - rect.top) / rect.height,
    };
  };

  const hitTestLayer = (clientX: number, clientY: number): Layer | null => {
    const { nx, ny } = clientToNorm(clientX, clientY);
    const px = nx * scene.width;
    const py = ny * scene.height;
    const liveLayers = isPlaying ? evaluateSceneLayers(scene, timeRef.current) : evaluatedLayers;

    for (let i = liveLayers.length - 1; i >= 0; i--) {
      const l = liveLayers[i];
      if (!l.visible || l.locked) continue;
      const { cx, cy } = getLayerCenterPx(l, scene.width, scene.height);
      const rad = (-l.rotation * Math.PI) / 180;
      const dx = px - cx;
      const dy = py - cy;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      const hw = Math.max(l.width * 0.5, 40);
      const hh = Math.max(l.height * 0.5, 36);
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) {
        return l;
      }
    }
    return null;
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (previewMode) {
      const { nx, ny } = clientToNorm(e.clientX, e.clientY);
      onPreviewPointerDown(nx, ny);
      return;
    }
    const hit = hitTestLayer(e.clientX, e.clientY);
    if (!hit) {
      onSelect(null);
      return;
    }
    onSelect(hit.id);
    if (!hit.locked) {
      onStartEdit();
      setDrag({
        type: 'move',
        id: hit.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: hit.x,
        origY: hit.y,
      });
    }
  };

  const handleStageMouseMove = (e: React.MouseEvent) => {
    if (!previewMode) return;
    const { nx, ny } = clientToNorm(e.clientX, e.clientY);
    onPreviewPointerMove(nx, ny);
  };

  const handleStageMouseUp = () => {
    if (previewMode) onPreviewPointerUp();
  };

  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: MouseEvent) => {
      if (drag.type === 'move') {
        const dxNorm = (e.clientX - drag.startClientX) / displayW;
        const dyNorm = (e.clientY - drag.startClientY) / displayH;
        let nx = drag.origX + dxNorm;
        let ny = drag.origY + dyNorm;

        if (snapping && Math.abs(nx - 0.5) < 0.012) {
          nx = 0.5;
          setSnapX(true);
        } else {
          setSnapX(false);
        }
        if (snapping && Math.abs(ny - 0.5) < 0.012) {
          ny = 0.5;
          setSnapY(true);
        } else {
          setSnapY(false);
        }

        onUpdateLayerTransform(drag.id, { x: nx, y: ny });
      } else if (drag.type === 'resize') {
        const dxPx = (e.clientX - drag.startClientX) / scale;
        const dyPx = (e.clientY - drag.startClientY) / scale;
        const signX = drag.corner === 'ne' || drag.corner === 'se' ? 1 : -1;
        const signY = drag.corner === 'sw' || drag.corner === 'se' ? 1 : -1;
        let nw = Math.max(24, drag.origW + dxPx * signX * 2);
        let nh = Math.max(24, drag.origH + dyPx * signY * 2);
        if (e.shiftKey) {
          const ratio = drag.origW / Math.max(1, drag.origH);
          nh = nw / ratio;
        }
        onUpdateLayerTransform(drag.id, { width: Math.round(nw), height: Math.round(nh) });
      } else if (drag.type === 'rotate') {
        const angle = Math.atan2(e.clientY - drag.centerY, e.clientX - drag.centerX);
        let deg = drag.origRot + ((angle - drag.startAngle) * 180) / Math.PI;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        onUpdateLayerTransform(drag.id, { rotation: Math.round(deg) });
      } else if (drag.type === 'vertex') {
        const dxScreen = e.clientX - drag.startClientX;
        const dyScreen = e.clientY - drag.startClientY;
        const rad = (-drag.layerRot * Math.PI) / 180;
        const ldx = dxScreen * Math.cos(rad) - dyScreen * Math.sin(rad);
        const ldy = dxScreen * Math.sin(rad) + dyScreen * Math.cos(rad);
        const halfW = Math.max(8, drag.layerW * 0.5 * scale);
        const halfH = Math.max(8, drag.layerH * 0.5 * scale);
        const nextPts: Array<[number, number]> = drag.origPts.map((pt, idx) => {
          if (idx !== drag.index) return [pt[0], pt[1]];
          const nx = Math.max(-1.25, Math.min(1.25, +(pt[0] + ldx / halfW).toFixed(3)));
          const ny = Math.max(-1.25, Math.min(1.25, +(pt[1] + ldy / halfH).toFixed(3)));
          return [nx, ny];
        });
        onUpdateCustomPoints(drag.id, nextPts);
      }
    };

    const handleUp = () => {
      setDrag(null);
      setSnapX(false);
      setSnapY(false);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [drag, displayW, displayH, scale, snapping, onUpdateLayerTransform, onUpdateCustomPoints]);

  const startResize = (e: React.MouseEvent, corner: 'nw' | 'ne' | 'sw' | 'se') => {
    e.stopPropagation();
    if (!selectedLayer || selectedLayer.locked) return;
    onStartEdit();
    setDrag({
      type: 'resize',
      id: selectedLayer.id,
      corner,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origW: selectedLayer.width,
      origH: selectedLayer.height,
    });
  };

  const startRotate = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedLayer || selectedLayer.locked || !canvasRef.current) return;
    onStartEdit();
    const rect = canvasRef.current.getBoundingClientRect();
    const { cx, cy } = getLayerCenterPx(selectedLayer, scene.width, scene.height);
    const screenCx = rect.left + (cx / scene.width) * rect.width;
    const screenCy = rect.top + (cy / scene.height) * rect.height;
    setDrag({
      type: 'rotate',
      id: selectedLayer.id,
      centerX: screenCx,
      centerY: screenCy,
      startAngle: Math.atan2(e.clientY - screenCy, e.clientX - screenCx),
      origRot: selectedLayer.rotation,
    });
  };

  const startVertexDrag = (
    e: React.MouseEvent,
    index: number,
    pts: Array<[number, number]>
  ) => {
    e.stopPropagation();
    if (!selectedLayer || selectedLayer.locked) return;
    onStartEdit();
    setDrag({
      type: 'vertex',
      id: selectedLayer.id,
      index,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPts: pts.map((p) => [p[0], p[1]] as [number, number]),
      layerW: selectedLayer.width,
      layerH: selectedLayer.height,
      layerRot: selectedLayer.rotation,
    });
  };

  const selCenter = selectedLayer
    ? getLayerCenterPx(selectedLayer, scene.width, scene.height)
    : null;

  const viewportStyle: React.CSSProperties | undefined =
    viewportBg === 'solid'
      ? { backgroundImage: 'none' }
      : viewportBg === 'grid'
        ? {
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }
        : undefined;

  return (
    <main
      className="viewport"
      style={viewportStyle}
      ref={viewportRef}
      onMouseDown={(e) => {
        handleStageMouseDown(e);
      }}
      onMouseMove={handleStageMouseMove}
      onMouseUp={handleStageMouseUp}
    >
      {/* Floating FPS Counter (direct DOM update, zero React re-renders) */}
      {showFps && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onToggleFps}
          title={t('Кликни чтобы скрыть FPS-счётчик', 'Click to hide FPS counter')}
          style={{
            position: 'absolute',
            top: 10,
            right: 12,
            zIndex: 16,
            padding: '3px 8px',
            borderRadius: 5,
            background: 'rgba(20, 21, 25, 0.88)',
            border: '1px solid var(--border)',
            fontFamily: 'var(--font-mono)',
            fontSize: 10.5,
            color: '#93c5fd',
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <span ref={fpsDomRef}>-- FPS</span>
        </div>
      )}

      {/* Floating Pages / Magic Move Bar */}
      <div className="pages-bar" onMouseDown={(e) => e.stopPropagation()}>
        {pages.map((pg) => {
          const isActive = pg.id === activePageId;
          return (
            <button
              key={pg.id}
              className={`page-tab ${isActive ? 'active' : ''}`}
              onClick={() => onSwitchPage(pg.id)}
              title={
                previewMode
                  ? `Magic Move -> ${pg.name}`
                  : `Переключить на ${pg.name} (состояния объектов сохраняются автоматически)`
              }
            >
              <span>{pg.name}</span>
              {!previewMode && pages.length > 1 && (
                <span
                  style={{ display: 'inline-flex', opacity: 0.7 }}
                  title="Удалить экран"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePage(pg.id);
                  }}
                >
                  <X size={10} />
                </span>
              )}
            </button>
          );
        })}
        {!previewMode && (
          <button
            className="page-tab"
            onClick={onAddPage}
            title={t('Добавить новый экран (Magic Move состояние)', 'Add new artboard / Magic Move screen')}
          >
            <Plus size={11} />
            <span>{t('Экран', 'Screen')}</span>
          </button>
        )}
        {pages.length > 1 && onUpdatePageTransition && (() => {
          const activePg = pages.find((p) => p.id === activePageId) ?? pages[0];
          return (
            <>
              <div className="divider-v" style={{ height: 14, margin: '0 2px' }} />
              <select
                className="select"
                style={{ height: 22, fontSize: 10.5, padding: '0 5px', maxWidth: 96 }}
                value={activePg.transitionKind ?? 'magic-move'}
                onChange={(e) =>
                  onUpdatePageTransition(activePg.id, {
                    transitionKind: e.target.value as PageTransitionKind,
                  })
                }
                title={t('Эффект перехода на этот экран', 'Transition effect when switching to this screen')}
              >
                <option value="magic-move">Magic Move</option>
                <option value="fade">Fade</option>
                <option value="slide-left">Slide</option>
                <option value="zoom">Zoom</option>
                <option value="instant">Instant</option>
              </select>
              <input
                type="number"
                className="input"
                style={{ width: 46, height: 22, fontSize: 10.5, padding: '0 4px', fontFamily: 'var(--font-mono)' }}
                min={0.1}
                max={2.5}
                step={0.05}
                value={activePg.transitionDuration ?? 0.55}
                onChange={(e) =>
                  onUpdatePageTransition(activePg.id, {
                    transitionDuration: Math.max(0.1, Math.min(2.5, parseFloat(e.target.value) || 0.55)),
                  })
                }
                title={t('Длительность перехода (сек)', 'Transition duration (sec)')}
              />
            </>
          );
        })()}
      </div>

      <div
        className="stage-wrap"
        style={{
          width: displayW,
          height: displayH,
          cursor: previewMode ? 'pointer' : 'default',
        }}
      >
        <canvas ref={canvasRef} className="stage-canvas" />

        {snapX && <div className="snap-guide-x" />}
        {snapY && <div className="snap-guide-y" />}

        {/* Faint dashed outline for objects positioned outside the canvas so you can always see & grab them */}
        {!previewMode &&
          showOutOfBounds &&
          evaluatedLayers.map((l) => {
            if (!l.visible || l.id === selectedId) return null;
            const outOfBounds = l.x < 0.02 || l.x > 0.98 || l.y < 0.02 || l.y > 0.98;
            if (!outOfBounds) return null;
            const c = getLayerCenterPx(l, scene.width, scene.height);
            return (
              <div
                key={`oob_${l.id}`}
                style={{
                  position: 'absolute',
                  left: `${(c.cx / scene.width) * 100}%`,
                  top: `${(c.cy / scene.height) * 100}%`,
                  width: l.width * scale,
                  height: l.height * scale,
                  transform: `translate(-50%, -50%) rotate(${l.rotation}deg)`,
                  border: '1px dashed rgba(148, 163, 184, 0.55)',
                  background: 'rgba(99, 102, 241, 0.07)',
                  pointerEvents: 'none',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'rgba(226, 232, 240, 0.7)',
                  fontSize: 10,
                }}
              >
                {l.name}
              </div>
            );
          })}

        {!previewMode && !isPlaying && selectedLayer && selectedLayer.visible && selCenter && (
          <>
            {/* Anchor point indicator */}
            <div
              style={{
                position: 'absolute',
                left: `${selectedLayer.x * 100}%`,
                top: `${selectedLayer.y * 100}%`,
                width: 8,
                height: 8,
                borderRadius: 99,
                background: '#38bdf8',
                border: '1.5px solid #fff',
                transform: 'translate(-50%, -50%)',
                pointerEvents: 'none',
                zIndex: 8,
              }}
            />

            <div
              className="gizmo-box"
              style={{
                left: `${(selCenter.cx / scene.width) * 100}%`,
                top: `${(selCenter.cy / scene.height) * 100}%`,
                width: selectedLayer.width * scale,
                height: selectedLayer.height * scale,
                transform: `translate(-50%, -50%) rotate(${selectedLayer.rotation}deg)`,
              }}
            >
              {!selectedLayer.locked && (
                <>
                  <div
                    className="gizmo-rot-handle"
                    title="Повернуть (Shift = шаг 15°)"
                    onMouseDown={startRotate}
                  />
                  <div
                    className="gizmo-handle"
                    style={{ left: 0, top: 0, cursor: 'nwse-resize' }}
                    onMouseDown={(e) => startResize(e, 'nw')}
                  />
                  <div
                    className="gizmo-handle"
                    style={{ left: '100%', top: 0, cursor: 'nesw-resize' }}
                    onMouseDown={(e) => startResize(e, 'ne')}
                  />
                  <div
                    className="gizmo-handle"
                    style={{ left: 0, top: '100%', cursor: 'nesw-resize' }}
                    onMouseDown={(e) => startResize(e, 'sw')}
                  />
                  <div
                    className="gizmo-handle"
                    style={{ left: '100%', top: '100%', cursor: 'nwse-resize' }}
                    onMouseDown={(e) => startResize(e, 'se')}
                  />
                  {selectedLayer.type === 'shape' &&
                    selectedLayer.shapeKind === 'custom-poly' &&
                    (() => {
                      const pts =
                        selectedLayer.customPoints && selectedLayer.customPoints.length >= 3
                          ? selectedLayer.customPoints
                          : ([
                              [0, -0.92],
                              [0.9, -0.25],
                              [0.58, 0.88],
                              [-0.58, 0.88],
                              [-0.9, -0.25],
                            ] as Array<[number, number]>);
                      return pts.map((pt, idx) => (
                        <div
                          key={`v_${idx}`}
                          className="poly-vertex-handle"
                          style={{
                            left: `${(pt[0] * 0.5 + 0.5) * 100}%`,
                            top: `${(pt[1] * 0.5 + 0.5) * 100}%`,
                          }}
                          title={`Точка ${idx + 1} (перетащи для изменения формы)`}
                          onMouseDown={(e) => startVertexDrag(e, idx, pts)}
                        />
                      ));
                    })()}
                </>
              )}
            </div>
          </>
        )}
      </div>

      <div className="viewport-hud" onMouseDown={(e) => e.stopPropagation()}>
        {previewMode && (
          <>
            <span style={{ color: '#38bdf8', fontWeight: 600 }}>LIVE SITE PREVIEW</span>
            <div className="divider-v" style={{ height: 12 }} />
          </>
        )}
        <span>
          {scene.width}×{scene.height} · {scene.fps}fps
        </span>
        <div className="divider-v" style={{ height: 12 }} />
        {/* 1-click Preview Resolution Quality (Export is always 100%) */}
        <div
          style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}
          title={t('Качество превью (экспорт PNG/MP4 всегда 100%)', 'Preview resolution (PNG/MP4 export is always 100%)')}
        >
          {([1, 0.75, 0.5] as Array<1 | 0.75 | 0.5>).map((q) => (
            <button
              key={q}
              className="icon-mini"
              style={{
                width: 'auto',
                padding: '0 5px',
                fontSize: 10,
                fontFamily: 'var(--font-mono)',
                background: previewScale === q ? 'var(--accent)' : 'transparent',
                color: previewScale === q ? '#fff' : 'var(--text-secondary)',
              }}
              onClick={() => onChangePreviewScale(q)}
            >
              {Math.round(q * 100)}%
            </button>
          ))}
        </div>
        <div className="divider-v" style={{ height: 12 }} />
        <button
          className="icon-mini"
          style={{
            width: 'auto',
            padding: '0 5px',
            fontSize: 10,
            fontFamily: 'var(--font-mono)',
            color: showFps ? '#93c5fd' : 'var(--text-muted)',
          }}
          onClick={onToggleFps}
          title={t('Показать / скрыть FPS-счётчик', 'Toggle FPS counter')}
        >
          FPS
        </button>
        <div className="divider-v" style={{ height: 12 }} />
        <button
          className="icon-mini"
          onClick={() => setZoomMul((z) => Math.max(0.4, +(z - 0.15).toFixed(2)))}
          title="Уменьшить"
        >
          <ZoomOut size={13} />
        </button>
        <span>{Math.round(scale * 100)}%</span>
        <button
          className="icon-mini"
          onClick={() => setZoomMul((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
          title="Увеличить"
        >
          <ZoomIn size={13} />
        </button>
        <button className="icon-mini" onClick={() => setZoomMul(1)} title="По размеру окна">
          <Maximize2 size={12} />
        </button>
      </div>
    </main>
  );
});
