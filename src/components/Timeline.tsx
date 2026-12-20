import React, { useRef, useState } from 'react';
import {
  Activity,
  CircleDot,
  Diamond,
  Music,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatableProp, EasingKind, Keyframe, Layer } from '../types';
import { AudioTrackData } from '../engine/audioEngine';
import { GraphEditorModal } from './GraphEditorModal';
import { useLang } from '../i18n';

interface TimelineProps {
  layers: Layer[];
  selectedLayerId: string | null;
  currentTime: number;
  duration: number;
  fps: number;
  isPlaying: boolean;
  autoKey: boolean;
  audioTrack: AudioTrackData | null;
  onUploadAudio: (file: File) => void;
  onClearAudio: () => void;
  onSetAudioVolume?: (vol: number) => void;
  onToggleAutoKey: () => void;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onChangeDuration: (dur: number) => void;
  onChangeFps: (fps: number) => void;
  onSelectLayer: (id: string) => void;
  onUpdateLayerClip: (layerId: string, inTime: number, outTime: number | null) => void;
  onUpdateKeyframe: (
    layerId: string,
    prop: AnimatableProp,
    kfId: string,
    patch: Partial<Keyframe>
  ) => void;
  onDeleteKeyframe: (layerId: string, prop: AnimatableProp, kfId: string) => void;
  onAddQuickKeyframe: (layerId: string) => void;
  onStartEdit?: () => void;
  playheadDomRef?: React.RefObject<HTMLDivElement | null>;
  timecodeDomRef?: React.RefObject<HTMLSpanElement | null>;
}

const PROP_NAMES: Record<AnimatableProp, string> = {
  x: 'Позиция X',
  y: 'Позиция Y',
  width: 'Ширина',
  height: 'Высота',
  rotation: 'Поворот',
  tiltX: '3D Tilt X',
  tiltY: '3D Tilt Y',
  opacity: 'Прозрачность',
  cornerRadius: 'Скругление',
  blur: 'Блюр',
  refraction: 'Преломление',
  glow: 'Свечение',
  mergeStrength: 'Слипание',
};

export const Timeline: React.FC<TimelineProps> = React.memo(({
  layers,
  selectedLayerId,
  currentTime,
  duration,
  fps,
  isPlaying,
  autoKey,
  audioTrack,
  onUploadAudio,
  onClearAudio,
  onSetAudioVolume,
  onToggleAutoKey,
  onSeek,
  onTogglePlay,
  onChangeDuration,
  onChangeFps,
  onSelectLayer,
  onUpdateLayerClip,
  onUpdateKeyframe,
  onDeleteKeyframe,
  onAddQuickKeyframe,
  onStartEdit,
  playheadDomRef,
  timecodeDomRef,
}) => {
  const tracksRef = useRef<HTMLDivElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const { t, tr } = useLang();
  const [selectedKf, setSelectedKf] = useState<{
    layerId: string;
    prop: AnimatableProp;
    kfId: string;
  } | null>(null);
  const [showGraphEditor, setShowGraphEditor] = useState(false);
  const [audioMuted, setAudioMuted] = useState(false);

  const clientXToTime = (clientX: number) => {
    const el = tracksRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return +(norm * duration).toFixed(2);
  };

  const handleRulerMouseDown = (e: React.MouseEvent) => {
    onSeek(clientXToTime(e.clientX));
    const move = (ev: MouseEvent) => onSeek(clientXToTime(ev.clientX));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const startDragClipEdge = (
    e: React.MouseEvent,
    layer: Layer,
    edge: 'left' | 'right'
  ) => {
    e.stopPropagation();
    onSelectLayer(layer.id);
    onStartEdit?.();
    const curOut = layer.outTime ?? duration;

    const move = (ev: MouseEvent) => {
      const t = clientXToTime(ev.clientX);
      if (edge === 'left') {
        const nextIn = Math.max(0, Math.min(curOut - 0.1, t));
        onUpdateLayerClip(layer.id, nextIn, layer.outTime);
      } else {
        const nextOut = Math.max(layer.inTime + 0.1, Math.min(duration, t));
        onUpdateLayerClip(layer.id, layer.inTime, nextOut >= duration - 0.03 ? null : nextOut);
      }
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const startDragKf = (
    e: React.MouseEvent,
    layerId: string,
    prop: AnimatableProp,
    kf: Keyframe
  ) => {
    e.stopPropagation();
    setSelectedKf({ layerId, prop, kfId: kf.id });
    onSelectLayer(layerId);
    onStartEdit?.();
    onSeek(kf.time);

    const move = (ev: MouseEvent) => {
      const nt = clientXToTime(ev.clientX);
      onUpdateKeyframe(layerId, prop, kf.id, { time: nt });
      onSeek(nt);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const trackRows: Array<
    | { kind: 'layer'; layer: Layer }
    | { kind: 'prop'; layer: Layer; prop: AnimatableProp; kfs: Keyframe[] }
  > = [];

  for (const l of layers) {
    trackRows.push({ kind: 'layer', layer: l });
    const entries = Object.entries(l.keyframes) as Array<[AnimatableProp, Keyframe[] | undefined]>;
    for (const [prop, kfs] of entries) {
      if (kfs && kfs.length > 0) {
        trackRows.push({ kind: 'prop', layer: l, prop, kfs });
      }
    }
  }

  let activeKfObj: Keyframe | null = null;
  if (selectedKf) {
    const l = layers.find((x) => x.id === selectedKf.layerId);
    activeKfObj =
      (l?.keyframes[selectedKf.prop] ?? []).find((k) => k.id === selectedKf.kfId) ?? null;
  }

  const ticks: number[] = [];
  const step = duration <= 5 ? 0.5 : duration <= 15 ? 1 : duration <= 45 ? 5 : 10;
  for (let t = 0; t <= duration + 0.001; t += step) {
    ticks.push(+t.toFixed(1));
  }

  return (
    <section className="timeline">
      <div className="timeline-toolbar">
        <div className="topbar-group">
          <button
            className="btn btn-icon btn-primary"
            onClick={onTogglePlay}
            title="Play / Pause (Space)"
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button className="btn btn-icon" onClick={() => onSeek(0)} title="В начало">
            <RotateCcw size={13} />
          </button>

          <button
            className={`btn btn-sm ${autoKey ? 'btn-danger' : ''}`}
            style={
              autoKey
                ? { background: 'rgba(239,68,68,0.22)', borderColor: 'rgba(239,68,68,0.6)', color: '#fecaca' }
                : undefined
            }
            onClick={onToggleAutoKey}
            title="Автозапись ключей"
          >
            <CircleDot size={12} />
            <span>Auto-Key {autoKey ? 'ON' : 'OFF'}</span>
          </button>

          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, marginLeft: 4 }}>
            <span ref={timecodeDomRef}>{currentTime.toFixed(2)}s</span>{' '}
            <span style={{ color: 'var(--text-muted)' }}>/ {duration}s</span>
          </span>

          <div className="divider-v" />

          <label style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
            <span>{t('Длит.(с):', 'Dur.(s):')}</span>
            <input
              type="number"
              className="input"
              style={{ width: 58, height: 24, fontSize: 11, fontFamily: 'var(--font-mono)' }}
              min={1}
              max={600}
              step={0.5}
              value={duration}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0.5 && v <= 600) onChangeDuration(v);
              }}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
            <span>FPS:</span>
            <select
              className="select"
              style={{ height: 24, fontSize: 11 }}
              value={fps}
              onChange={(e) => onChangeFps(parseInt(e.target.value, 10))}
            >
              <option value={24}>24</option>
              <option value={30}>30</option>
              <option value={60}>60</option>
              <option value={120}>120</option>
            </select>
          </label>

          <button
            className="btn btn-sm btn-accent-soft"
            onClick={() => audioInputRef.current?.click()}
            title="Загрузить музыку (.mp3 / .wav) для Waveform, Beat Markers и аудиореактивности!"
          >
            <Music size={11} />
            <span>{audioTrack ? t('Сменить трек', 'Change Audio') : t('+ Аудио трек', '+ Audio')}</span>
          </button>
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadAudio(f);
              e.target.value = '';
            }}
          />

          {selectedLayerId && (
            <button
              className="btn btn-sm"
              onClick={() => onAddQuickKeyframe(selectedLayerId)}
              title="Поставить ключи X, Y, Ширина, Высота и Поворот"
            >
              <Diamond size={11} />
              <span>{t('Ключ', 'Key')}</span>
            </button>
          )}
        </div>

        <div className="topbar-group">
          {selectedKf && activeKfObj ? (
            <>
              <span style={{ color: 'var(--text-secondary)', fontSize: 11 }}>Кривая:</span>
              <select
                className="select"
                style={{ height: 24, fontSize: 11 }}
                value={activeKfObj.easing}
                onChange={(e) =>
                  onUpdateKeyframe(selectedKf.layerId, selectedKf.prop, selectedKf.kfId, {
                    easing: e.target.value as EasingKind,
                  })
                }
              >
                <option value="easeInOut">Ease In-Out</option>
                <option value="spring">Spring (Пружина)</option>
                <option value="easeOutExpo">Expo Out</option>
                <option value="easeOutBack">Back Out</option>
                <option value="linear">Linear</option>
                <option value="custom">Custom Bezier</option>
              </select>
              <button
                className="btn btn-sm btn-accent-soft"
                onClick={() => setShowGraphEditor(true)}
                title="Открыть визуальный Graph Editor (редактор кривой Безье)"
              >
                <Activity size={11} />
                <span>График</span>
              </button>
              <button
                className="btn btn-sm btn-danger"
                onClick={() => {
                  onDeleteKeyframe(selectedKf.layerId, selectedKf.prop, selectedKf.kfId);
                  setSelectedKf(null);
                }}
                title="Удалить ключ"
              >
                <Trash2 size={11} />
              </button>
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
              {t(
                'Кликни по ◆ для Graph Editor · Загрузи трек для Beat Markers & пульсации в бит',
                'Click ◆ for Graph Editor · Load audio for Beat Markers & bass reactivity'
              )}
            </span>
          )}
        </div>
      </div>

      <div className="timeline-body">
        <div className="timeline-labels">
          <div className="timeline-ruler-spacer">{t('Дорожки', 'Tracks')}</div>
          {audioTrack && (
            <div
              className="timeline-track-label"
              style={{
                height: 36,
                background: 'rgba(236, 72, 153, 0.08)',
                color: '#f9a8d4',
                fontWeight: 600,
              }}
            >
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <Music size={11} /> {audioTrack.name}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  className="icon-mini"
                  onClick={() => {
                    const next = !audioMuted;
                    setAudioMuted(next);
                    onSetAudioVolume?.(next ? 0 : 0.85);
                  }}
                  title={audioMuted ? t('Включить звук', 'Unmute') : t('Выключить звук', 'Mute')}
                >
                  {audioMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                </button>
                <button className="icon-mini" onClick={onClearAudio} title={t('Убрать трек', 'Remove audio')}>
                  <Trash2 size={11} />
                </button>
              </div>
            </div>
          )}
          {trackRows.map((row) =>
            row.kind === 'layer' ? (
              <div
                key={`lbl_${row.layer.id}`}
                className="timeline-track-label"
                style={{
                  fontWeight: 600,
                  color:
                    row.layer.id === selectedLayerId
                      ? 'var(--accent-bright)'
                      : 'var(--text-primary)',
                  cursor: 'pointer',
                }}
                onClick={() => onSelectLayer(row.layer.id)}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {row.layer.parentId ? '↳ ' : ''}
                  {row.layer.name}
                </span>
              </div>
            ) : (
              <div
                key={`lbl_${row.layer.id}_${row.prop}`}
                className="timeline-track-label"
                style={{ paddingLeft: 22 }}
              >
                <span>{tr(PROP_NAMES[row.prop])}</span>
              </div>
            )
          )}
        </div>

        <div className="timeline-tracks" ref={tracksRef}>
          <div className="timeline-ruler" onMouseDown={handleRulerMouseDown}>
            {ticks.map((t) => (
              <div
                key={t}
                className="ruler-tick"
                style={{ left: `${(t / duration) * 100}%` }}
              >
                {t}s
              </div>
            ))}
            {/* Detected Beat Markers on the ruler! */}
            {audioTrack &&
              audioTrack.beatMarkers
                .filter((bt) => bt <= duration)
                .map((bt, idx) => (
                  <div
                    key={`bm_${idx}`}
                    title={`Beat @ ${bt.toFixed(2)}s (клик = перейти)`}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      onSeek(bt);
                    }}
                    style={{
                      position: 'absolute',
                      left: `${(bt / duration) * 100}%`,
                      bottom: 0,
                      width: 3,
                      height: 8,
                      background: '#f59e0b',
                      borderRadius: '2px 2px 0 0',
                      transform: 'translateX(-50%)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
          </div>

          <div
            ref={playheadDomRef}
            className="playhead"
            style={{ left: `${Math.min(100, (currentTime / duration) * 100)}%` }}
          />

          {/* Audio Waveform Row (time-aligned 1:1 with scene duration & beat markers!) */}
          {audioTrack && (
            <div
              className="timeline-row"
              style={{
                height: 36,
                background: 'rgba(236, 72, 153, 0.05)',
                overflow: 'hidden',
              }}
              onMouseDown={handleRulerMouseDown}
            >
              <svg
                width="100%"
                height="36"
                viewBox="0 0 260 36"
                preserveAspectRatio="none"
                style={{ display: 'block', pointerEvents: 'none' }}
              >
                {Array.from({ length: 260 }, (_, idx) => {
                  const tSec = (idx / 260) * duration;
                  const trackDur = Math.max(0.1, audioTrack.duration);
                  const norm = ((tSec % trackDur) + trackDur) % trackDur / trackDur;
                  const srcIdx = Math.min(
                    audioTrack.waveform.length - 1,
                    Math.floor(norm * audioTrack.waveform.length)
                  );
                  const pk = audioTrack.waveform[srcIdx] ?? 0;
                  const h = Math.max(2, pk * 30);
                  return (
                    <rect
                      key={idx}
                      x={idx}
                      y={(36 - h) * 0.5}
                      width={0.75}
                      height={h}
                      fill={audioMuted ? 'rgba(148, 163, 184, 0.35)' : 'rgba(236, 72, 153, 0.65)'}
                    />
                  );
                })}
              </svg>
            </div>
          )}

          {trackRows.map((row) =>
            row.kind === 'layer' ? (() => {
              const inPct = Math.min(100, ((row.layer.inTime ?? 0) / duration) * 100);
              const outPct = Math.min(100, ((row.layer.outTime ?? duration) / duration) * 100);
              const wPct = Math.max(2, outPct - inPct);
              const clipBg =
                row.layer.type === 'text' || row.layer.type === 'svg'
                  ? 'rgba(56, 189, 248, 0.22)'
                  : row.layer.type === 'video'
                  ? 'rgba(236, 72, 153, 0.24)'
                  : 'rgba(99, 102, 241, 0.22)';
              const clipBorder =
                row.layer.id === selectedLayerId
                  ? 'rgba(129, 140, 248, 0.8)'
                  : 'rgba(255,255,255,0.14)';

              return (
                <div
                  key={`trk_${row.layer.id}`}
                  className="timeline-row"
                  onMouseDown={handleRulerMouseDown}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: 4,
                      bottom: 4,
                      left: `${inPct}%`,
                      width: `${wPct}%`,
                      background: clipBg,
                      border: `1px solid ${clipBorder}`,
                      borderRadius: 4,
                      pointerEvents: 'none',
                    }}
                  >
                    <div
                      title="Тянуть начало появления (In)"
                      onMouseDown={(e) => startDragClipEdge(e, row.layer, 'left')}
                      style={{
                        position: 'absolute',
                        left: -2,
                        top: 0,
                        bottom: 0,
                        width: 7,
                        cursor: 'ew-resize',
                        pointerEvents: 'auto',
                        background: 'rgba(255,255,255,0.28)',
                        borderRadius: '3px 0 0 3px',
                      }}
                    />
                    <div
                      title="Тянуть конец показа (Out)"
                      onMouseDown={(e) => startDragClipEdge(e, row.layer, 'right')}
                      style={{
                        position: 'absolute',
                        right: -2,
                        top: 0,
                        bottom: 0,
                        width: 7,
                        cursor: 'ew-resize',
                        pointerEvents: 'auto',
                        background: 'rgba(255,255,255,0.28)',
                        borderRadius: '0 3px 3px 0',
                      }}
                    />
                  </div>
                </div>
              );
            })() : (
              <div
                key={`trk_${row.layer.id}_${row.prop}`}
                className="timeline-row"
                onMouseDown={handleRulerMouseDown}
              >
                {row.kfs.map((kf) => {
                  const isSel =
                    selectedKf?.layerId === row.layer.id &&
                    selectedKf?.prop === row.prop &&
                    selectedKf?.kfId === kf.id;
                  return (
                    <div
                      key={kf.id}
                      className={`kf-diamond ${isSel ? 'selected' : ''}`}
                      style={{ left: `${Math.min(100, (kf.time / duration) * 100)}%` }}
                      title={`${PROP_NAMES[row.prop]} @ ${kf.time.toFixed(2)}s = ${kf.value.toFixed(2)} (${kf.easing})`}
                      onMouseDown={(e) => startDragKf(e, row.layer.id, row.prop, kf)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setSelectedKf({ layerId: row.layer.id, prop: row.prop, kfId: kf.id });
                        setShowGraphEditor(true);
                      }}
                    />
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>

      {showGraphEditor && selectedKf && activeKfObj && (
        <GraphEditorModal
          bezier={activeKfObj.bezier ?? [0.22, 1, 0.36, 1]}
          onChange={(nextBez) =>
            onUpdateKeyframe(selectedKf.layerId, selectedKf.prop, selectedKf.kfId, {
              easing: 'custom',
              bezier: nextBez,
            })
          }
          onClose={() => setShowGraphEditor(false)}
        />
      )}
    </section>
  );
});
