import React, { useState } from 'react';
import {
  Cpu,
  ExternalLink,
  Keyboard,
  Languages,
  RotateCcw,
  Settings,
  Sliders,
  X,
} from 'lucide-react';
import { Lang, useLang } from '../i18n';
import { WebGLGpuInfo } from '../engine/webglRenderer';

export type ViewportBgStyle = 'dots' | 'solid' | 'grid';

export interface AppSettings {
  previewScale: 0.5 | 0.75 | 1;
  viewportBg: ViewportBgStyle;
  snapping: boolean;
  showOutOfBounds: boolean;
  showFps: boolean;
  autoSave: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  previewScale: 1,
  viewportBg: 'dots',
  snapping: true,
  showOutOfBounds: true,
  showFps: true,
  autoSave: true,
};

interface SettingsModalProps {
  settings: AppSettings;
  gpuInfo?: WebGLGpuInfo | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetProject: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  gpuInfo,
  onUpdateSettings,
  onResetProject,
  onClose,
}) => {
  const { lang, setLang, t } = useLang();
  const [tab, setTab] = useState<'general' | 'perf' | 'keys'>('general');

  const hasWebCodecs = typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={15} color="#3b82f6" />
            {t('Настройки Liquid Studio', 'Liquid Studio Settings')}
          </span>
          <button className="icon-mini" onClick={onClose} title={t('Закрыть', 'Close')}>
            <X size={15} />
          </button>
        </div>

        {/* Settings Tabs */}
        <div className="inspector-tabs" style={{ position: 'static' }}>
          <button
            className={`inspector-tab ${tab === 'general' ? 'active' : ''}`}
            onClick={() => setTab('general')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
          >
            <Sliders size={12} />
            <span>{t('Общие & Язык', 'General & Language')}</span>
          </button>
          <button
            className={`inspector-tab ${tab === 'perf' ? 'active' : ''}`}
            onClick={() => setTab('perf')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
          >
            <Cpu size={12} />
            <span>{t('Рендер & Холст', 'Render & Canvas')}</span>
          </button>
          <button
            className={`inspector-tab ${tab === 'keys' ? 'active' : ''}`}
            onClick={() => setTab('keys')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
          >
            <Keyboard size={12} />
            <span>{t('Клавиши & О программе', 'Shortcuts & About')}</span>
          </button>
        </div>

        <div className="modal-body" style={{ gap: 14 }}>
          {tab === 'general' && (
            <>
              <div className="prop-row" style={{ marginBottom: 0 }}>
                <div className="prop-header" style={{ marginBottom: 6 }}>
                  <span className="prop-label" style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-primary)', fontWeight: 500 }}>
                    <Languages size={13} />
                    {t('Язык интерфейса', 'Interface Language')}
                  </span>
                </div>
                <div className="seg-control">
                  {([
                    ['en', 'English'],
                    ['ru', 'Русский'],
                  ] as Array<[Lang, string]>).map(([code, label]) => (
                    <button
                      key={code}
                      className={`seg-btn ${lang === code ? 'active' : ''}`}
                      onClick={() => setLang(code)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="prop-row" style={{ marginBottom: 0 }}>
                <div className="prop-header" style={{ marginBottom: 6 }}>
                  <span className="prop-label" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                    {t('Фон рабочей области', 'Viewport Background')}
                  </span>
                </div>
                <div className="seg-control">
                  <button
                    className={`seg-btn ${settings.viewportBg === 'dots' ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ viewportBg: 'dots' })}
                  >
                    {t('Точки (Dot Grid)', 'Dot Grid')}
                  </button>
                  <button
                    className={`seg-btn ${settings.viewportBg === 'grid' ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ viewportBg: 'grid' })}
                  >
                    {t('Сетка', 'Grid Lines')}
                  </button>
                  <button
                    className={`seg-btn ${settings.viewportBg === 'solid' ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ viewportBg: 'solid' })}
                  >
                    {t('Чистый тёмный', 'Solid Dark')}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.autoSave}
                    onChange={(e) => onUpdateSettings({ autoSave: e.target.checked })}
                  />
                  <span className="prop-label" style={{ color: 'var(--text-primary)' }}>
                    {t('Автосохранение проекта в браузере (localStorage)', 'Auto-save project locally (localStorage)')}
                  </span>
                </label>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                  <span className="prop-label">
                    {t('Сбросить текущую сцену и очистить автосохранение', 'Reset scene & clear saved state')}
                  </span>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => {
                      onResetProject();
                      onClose();
                    }}
                  >
                    <RotateCcw size={11} />
                    <span>{t('Сбросить проект', 'Reset Scene')}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'perf' && (
            <>
              <div className="prop-row" style={{ marginBottom: 0 }}>
                <div className="prop-header" style={{ marginBottom: 6 }}>
                  <span className="prop-label" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                    {t('Качество превью в редакторе (PNG/MP4 всегда 100%)', 'Viewport Preview Quality (PNG/MP4 always 100%)')}
                  </span>
                </div>
                <div className="seg-control">
                  {([
                    [0.5, t('50% (Быстро)', '50% (Fast)')],
                    [0.75, t('75% (Баланс)', '75% (Balanced)')],
                    [1, t('100% (Нативно)', '100% (Native)')],
                  ] as Array<[0.5 | 0.75 | 1, string]>).map(([val, label]) => (
                    <button
                      key={val}
                      className={`seg-btn ${settings.previewScale === val ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ previewScale: val })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 9, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.snapping}
                    onChange={(e) => onUpdateSettings({ snapping: e.target.checked })}
                  />
                  <span className="prop-label" style={{ color: 'var(--text-primary)' }}>
                    {t('Магнитное прилипание к центру холста (Snapping)', 'Snap layers to canvas center')}
                  </span>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.showOutOfBounds}
                    onChange={(e) => onUpdateSettings({ showOutOfBounds: e.target.checked })}
                  />
                  <span className="prop-label" style={{ color: 'var(--text-primary)' }}>
                    {t('Показывать пунктирные контуры объектов за холстом', 'Show dashed outlines for off-canvas layers')}
                  </span>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.showFps}
                    onChange={(e) => onUpdateSettings({ showFps: e.target.checked })}
                  />
                  <span className="prop-label" style={{ color: 'var(--text-primary)' }}>
                    {t('Показывать FPS-счётчик в углу холста', 'Show FPS counter in viewport corner')}
                  </span>
                </label>
              </div>

              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: 'var(--bg-root)',
                  border: '1px solid var(--border)',
                  fontSize: 11,
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>WebGL2 GPU:</span>
                  <span
                    style={{
                      color: gpuInfo?.isSoftware ? '#f59e0b' : '#22c55e',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 340,
                    }}
                    title={gpuInfo?.renderer}
                  >
                    {gpuInfo ? `${gpuInfo.renderer}${gpuInfo.isSoftware ? ' (Software!)' : ''}` : 'Active'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>WebCodecs MP4 (H.264+AAC):</span>
                  <span style={{ color: hasWebCodecs ? '#22c55e' : '#f59e0b' }}>
                    {hasWebCodecs ? 'Ready' : 'Unavailable (Fallback)'}
                  </span>
                </div>
              </div>
            </>
          )}

          {tab === 'keys' && (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto',
                  gap: '6px 12px',
                  fontSize: 11.5,
                  padding: 10,
                  borderRadius: 6,
                  background: 'var(--bg-root)',
                  border: '1px solid var(--border)',
                }}
              >
                {[
                  [t('Поиск по всем командам', 'Open Command Palette'), 'Ctrl+K'],
                  [t('Старт / Пауза таймлайна', 'Play / Pause timeline'), 'Space'],
                  [t('Отменить / Повторить', 'Undo / Redo'), 'Ctrl+Z / Ctrl+Y'],
                  [t('Дублировать слой', 'Duplicate selected layer'), 'Ctrl+D'],
                  [t('Сохранить проект (.liquid.json)', 'Save project (.liquid.json)'), 'Ctrl+S'],
                  [t('Удалить выбранный слой', 'Delete selected layer'), 'Del / Backspace'],
                  [t('Пропорциональный ресайз / шаг 15°', 'Lock aspect / 15° rotate snap'), 'Shift + Drag'],
                ].map(([desc, key]) => (
                  <React.Fragment key={key}>
                    <span style={{ color: 'var(--text-secondary)' }}>{desc}</span>
                    <kbd
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 10.5,
                        padding: '1px 6px',
                        borderRadius: 4,
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {key}
                    </kbd>
                  </React.Fragment>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingTop: 6,
                  borderTop: '1px solid var(--border)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Liquid Studio v1.0.1</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    WebGL2 · Liquid Glass · Motion & Site Builder · MIT License
                  </div>
                </div>
                <button
                  className="btn btn-sm"
                  onClick={() => window.open('https://github.com/gemesplaytex-debug/Liquid-Studio', '_blank')}
                >
                  <ExternalLink size={12} />
                  <span>GitHub</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
