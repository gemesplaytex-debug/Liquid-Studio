import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  X,
} from 'lucide-react';
import { DEFAULT_SITE_CONFIG, SceneState, SiteExportConfig } from '../types';
import {
  exportWebsiteZip,
  generateReactComponent,
  generateStandaloneHTML,
} from '../engine/exporter';
import { useLang } from '../i18n';

interface ExportModalProps {
  scene: SceneState;
  onUpdateSiteConfig: (patch: Partial<SiteExportConfig>) => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  scene,
  onUpdateSiteConfig,
  onClose,
}) => {
  const [tab, setTab] = useState<'html' | 'react'>('html');
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState(false);
  const { t } = useLang();

  const config: SiteExportConfig = useMemo(
    () => ({
      ...DEFAULT_SITE_CONFIG,
      title: scene.name || 'Liquid Studio Site',
      ...(scene.siteConfig ?? {}),
    }),
    [scene.name, scene.siteConfig]
  );

  const htmlCode = useMemo(() => generateStandaloneHTML(scene, config), [scene, config]);
  const reactCode = useMemo(() => generateReactComponent(scene, config), [scene, config]);
  const activeCode = tab === 'html' ? htmlCode : reactCode;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadFile = () => {
    const blob = new Blob([activeCode], {
      type: tab === 'html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = tab === 'html' ? 'index.html' : 'LiquidScene.tsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadZip = async () => {
    setZipping(true);
    try {
      await exportWebsiteZip(scene, config);
    } finally {
      setZipping(false);
    }
  };

  const handleOpenLiveTab = () => {
    const blob = new Blob([htmlCode], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={16} color="#818cf8" />
            {t('Сборка сайта — HTML / React (Next.js) / ZIP', 'Export Site — HTML / React (Next.js) / ZIP')}
          </span>
          <button className="icon-mini" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="grid-2">
            <div className="prop-row" style={{ marginBottom: 0 }}>
              <span className="prop-label">{t('Заголовок вкладки (Title)', 'Page Title')}</span>
              <input
                className="input"
                value={config.title}
                onChange={(e) => onUpdateSiteConfig({ title: e.target.value })}
              />
            </div>
            <div className="prop-row" style={{ marginBottom: 0 }}>
              <span className="prop-label">{t('Заполнение экрана', 'Viewport Fit')}</span>
              <div className="seg-control">
                <button
                  className={`seg-btn ${config.fitMode === 'cover' ? 'active' : ''}`}
                  onClick={() => onUpdateSiteConfig({ fitMode: 'cover' })}
                >
                  {t('Весь экран (Cover)', 'Cover')}
                </button>
                <button
                  className={`seg-btn ${config.fitMode === 'contain' ? 'active' : ''}`}
                  onClick={() => onUpdateSiteConfig({ fitMode: 'contain' })}
                >
                  {t('Целиком (Contain)', 'Contain')}
                </button>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={config.scrollTrigger}
                onChange={(e) =>
                  onUpdateSiteConfig({
                    scrollTrigger: e.target.checked,
                    autoPlayTimeline: e.target.checked ? false : config.autoPlayTimeline,
                  })
                }
              />
              <span className="prop-label" style={{ color: 'var(--cyan)', fontWeight: 600 }}>
                ScrollTrigger (Скролл крутит таймлайн!)
              </span>
            </label>

            {config.scrollTrigger ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="prop-label">Высота скролла:</span>
                <input
                  type="number"
                  className="input"
                  style={{ width: 72, height: 24, fontFamily: 'var(--font-mono)' }}
                  min={200}
                  max={1000}
                  step={50}
                  value={config.scrollHeightVh}
                  onChange={(e) =>
                    onUpdateSiteConfig({ scrollHeightVh: Math.max(200, parseInt(e.target.value, 10) || 400) })
                  }
                />
                <span className="prop-label">vh</span>
              </div>
            ) : (
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={config.autoPlayTimeline}
                  onChange={(e) => onUpdateSiteConfig({ autoPlayTimeline: e.target.checked })}
                />
                <span className="prop-label">{t('Автозапуск таймлайна при открытии', 'Auto-play timeline on load')}</span>
              </label>
            )}
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.accessibleTextOverlay !== false}
              onChange={(e) => onUpdateSiteConfig({ accessibleTextOverlay: e.target.checked })}
            />
            <span className="prop-label">
              {t(
                'HTML-слой для текста (текст индексируется SEO и выделяется мышкой)',
                'Accessible HTML text overlay (SEO-indexable & selectable text)'
              )}
            </span>
          </label>

          {/* Tabs: Standalone HTML vs React/Next.js Component */}
          <div className="seg-control" style={{ maxWidth: 340 }}>
            <button
              className={`seg-btn ${tab === 'html' ? 'active' : ''}`}
              onClick={() => setTab('html')}
            >
              index.html (Чистый сайт)
            </button>
            <button
              className={`seg-btn ${tab === 'react' ? 'active' : ''}`}
              onClick={() => setTab('react')}
            >
              LiquidScene.tsx (React / Next.js)
            </button>
          </div>

          <pre className="code-preview" style={{ height: 220 }}>
            {activeCode}
          </pre>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-accent-soft" onClick={handleOpenLiveTab}>
              <ExternalLink size={14} />
              <span>{t('Открыть сайт в новой вкладке', 'Open Live Preview Tab')}</span>
            </button>

            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn" onClick={handleCopy}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? t('Скопировано', 'Copied') : t('Копировать', 'Copy')}</span>
              </button>
              <button className="btn" onClick={handleDownloadFile}>
                {tab === 'html' ? <Download size={14} /> : <Code2 size={14} />}
                <span>{tab === 'html' ? 'index.html' : 'LiquidScene.tsx'}</span>
              </button>
              <button
                className="btn btn-primary"
                onClick={handleDownloadZip}
                disabled={zipping}
                title="index.html + LiquidScene.tsx + project.liquid.json + README.md"
              >
                <Archive size={14} />
                <span>{zipping ? t('Архивация...', 'Zipping...') : t('Скачать ZIP сайта', 'Download ZIP')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
