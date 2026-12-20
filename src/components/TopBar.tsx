import React, { useRef } from 'react';
import {
  Code2,
  Download,
  Film,
  FolderOpen,
  Globe,
  MousePointerClick,
  Redo2,
  Save,
  Search,
  Settings,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import { CANVAS_PRESETS, SceneState } from '../types';
import { SCENE_PRESETS } from '../engine/presets';
import { useLang } from '../i18n';

interface TopBarProps {
  scene: SceneState;
  mode: 'editor' | 'site-builder';
  canUndo: boolean;
  canRedo: boolean;
  isExportingVideo: boolean;
  exportProgress: number;
  previewMode: boolean;
  savedLabel: string;
  onChangeMode: (m: 'editor' | 'site-builder') => void;
  onTogglePreviewMode: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSaveProject: () => void;
  onLoadProjectFile: (jsonText: string) => void;
  onLoadPreset: (presetId: string) => void;
  onChangeCanvasSize: (w: number, h: number) => void;
  onExportPNG: () => void;
  onExportVideo: () => void;
  onOpenCodeExport: () => void;
  onOpenSettings: () => void;
  onOpenCommandPalette: () => void;
}

export const TopBar: React.FC<TopBarProps> = React.memo(({
  scene,
  mode,
  canUndo,
  canRedo,
  isExportingVideo,
  exportProgress,
  previewMode,
  savedLabel,
  onChangeMode,
  onTogglePreviewMode,
  onUndo,
  onRedo,
  onSaveProject,
  onLoadProjectFile,
  onLoadPreset,
  onChangeCanvasSize,
  onExportPNG,
  onExportVideo,
  onOpenCodeExport,
  onOpenSettings,
  onOpenCommandPalette,
}) => {
  const currentPresetKey = `${scene.width}x${scene.height}`;
  const loadProjInput = useRef<HTMLInputElement>(null);
  const { lang, toggleLang, t } = useLang();

  return (
    <header className="topbar">
      <div className="topbar-group">
        <div className="brand">
          <div className="brand-badge">
            <Sparkles size={14} />
          </div>
          <span>Liquid Studio</span>
        </div>

        <div className="divider-v" />

        {/* Mode Switcher: Motion Editor vs Dedicated Site Builder */}
        <div className="seg-control" style={{ width: 192 }}>
          <button
            className={`seg-btn ${mode === 'editor' ? 'active' : ''}`}
            onClick={() => onChangeMode('editor')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
          >
            <Wand2 size={11} />
            <span>{t('Редактор', 'Editor')}</span>
          </button>
          <button
            className={`seg-btn ${mode === 'site-builder' ? 'active' : ''}`}
            onClick={() => onChangeMode('site-builder')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
          >
            <Globe size={11} />
            <span>{t('Билдер сайтов', 'Site Builder')}</span>
          </button>
        </div>

        <div className="divider-v" />

        <button className="btn btn-icon" onClick={onUndo} disabled={!canUndo} title="Отменить (Ctrl+Z)">
          <Undo2 size={14} />
        </button>
        <button className="btn btn-icon" onClick={onRedo} disabled={!canRedo} title="Повторить (Ctrl+Y)">
          <Redo2 size={14} />
        </button>

        <button
          className="btn btn-icon"
          onClick={onSaveProject}
          title="Сохранить проект (.liquid.json)"
        >
          <Save size={14} />
        </button>
        <button
          className="btn btn-icon"
          onClick={() => loadProjInput.current?.click()}
          title="Открыть проект (.liquid.json)"
        >
          <FolderOpen size={14} />
        </button>
        <input
          ref={loadProjInput}
          type="file"
          accept=".json,.liquid.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const r = new FileReader();
            r.onload = () => {
              if (typeof r.result === 'string') onLoadProjectFile(r.result);
            };
            r.readAsText(f);
            e.target.value = '';
          }}
        />

        <div className="divider-v" />

        <select
          className="select"
          style={{ maxWidth: 130 }}
          value=""
          onChange={(e) => {
            if (e.target.value) onLoadPreset(e.target.value);
          }}
          title="Загрузить готовую заготовку / шаблон"
        >
          <option value="" disabled>
            {t('Заготовки...', 'Presets...')}
          </option>
          {SCENE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>

        <select
          className="select"
          style={{ maxWidth: 132 }}
          value={currentPresetKey}
          onChange={(e) => {
            const [w, h] = e.target.value.split('x').map(Number);
            if (w && h) onChangeCanvasSize(w, h);
          }}
          title="Размер холста"
        >
          {CANVAS_PRESETS.map((c) => (
            <option key={c.id} value={`${c.width}x${c.height}`}>
              {c.label}
            </option>
          ))}
        </select>

        {savedLabel && (
          <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 4 }}>
            {savedLabel}
          </span>
        )}
      </div>

      <div className="topbar-group">
        <button
          className="btn btn-sm"
          onClick={onOpenCommandPalette}
          title={t('Поиск по командам (Ctrl+K)', 'Command Palette (Ctrl+K)')}
          style={{ gap: 4, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', fontSize: 10.5 }}
        >
          <Search size={12} />
          <span>Ctrl+K</span>
        </button>

        <button
          className="btn btn-icon"
          onClick={onOpenSettings}
          title={t('Настройки (Язык, Рендер, Клавиши)', 'Settings (Language, Render, Shortcuts)')}
        >
          <Settings size={14} />
        </button>

        <button
          className="btn btn-sm"
          onClick={toggleLang}
          title={t('Switch language to English', 'Переключить язык на русский')}
          style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, minWidth: 34, padding: '0 6px' }}
        >
          {lang.toUpperCase()}
        </button>

        <button
          className={`btn ${previewMode ? 'btn-primary' : ''}`}
          onClick={onTogglePreviewMode}
          title={t('Проверить клики, 3D Tilt, наведение и перетаскивание как на сайте', 'Test clicks, 3D hover tilt, drag & Magic Move live')}
        >
          {previewMode ? <Globe size={13} /> : <MousePointerClick size={13} />}
          <span>{previewMode ? t('Сайт: ВКЛ', 'Site: ON') : t('Тест сайта', 'Test Site')}</span>
        </button>

        <div className="divider-v" />

        <button className="btn" onClick={onExportPNG} title={t('Сохранить кадр в PNG', 'Export PNG frame')}>
          <Download size={13} />
          <span>PNG</span>
        </button>
        <button
          className="btn btn-accent-soft"
          onClick={onExportVideo}
          disabled={isExportingVideo}
          title={`H.264 + AAC MP4 (${scene.fps} FPS, ${scene.duration}s)`}
        >
          <Film size={13} />
          <span>
            {isExportingVideo ? `MP4 ${exportProgress}%` : `MP4 (${scene.fps}fps)`}
          </span>
        </button>
        <button
          className="btn btn-primary"
          onClick={onOpenCodeExport}
          title={t('Собрать сайт: HTML / React / ZIP', 'Export interactive site: HTML / React / ZIP')}
        >
          <Code2 size={13} />
          <span>{t('Собрать сайт', 'Export Site')}</span>
        </button>
      </div>
    </header>
  );
});
