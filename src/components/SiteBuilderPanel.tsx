import React from 'react';
import {
  Code2,
  Globe,
  LayoutTemplate,
  MousePointerClick,
  Plus,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { DEFAULT_SITE_CONFIG, SiteExportConfig } from '../types';
import { SITE_BUILDER_BLOCKS, SiteBlockTemplate } from '../engine/siteBlocks';
import { useLang } from '../i18n';

interface SiteBuilderPanelProps {
  siteConfig: SiteExportConfig;
  previewMode: boolean;
  onUpdateSiteConfig: (patch: Partial<SiteExportConfig>) => void;
  onInsertBlock: (block: SiteBlockTemplate) => void;
  onLoadSiteTemplate: (presetId: string) => void;
  onTogglePreview: () => void;
  onOpenExport: () => void;
}

export const SiteBuilderPanel: React.FC<SiteBuilderPanelProps> = ({
  siteConfig,
  previewMode,
  onUpdateSiteConfig,
  onInsertBlock,
  onLoadSiteTemplate,
  onTogglePreview,
  onOpenExport,
}) => {
  const cfg = { ...DEFAULT_SITE_CONFIG, ...siteConfig };
  const { t } = useLang();

  return (
    <aside className="panel left-panel">
      <div className="panel-section">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--accent-bright)' }}>
            <Globe size={12} /> {t('Билдер сайтов', 'Site Builder')}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button
            className={`btn ${previewMode ? 'btn-primary' : 'btn-accent-soft'}`}
            style={{ width: '100%' }}
            onClick={onTogglePreview}
          >
            <MousePointerClick size={13} />
            <span>{previewMode ? t('Выйти из теста сайта', 'Exit Live Test') : t('Тестировать сайт сейчас', 'Test Site Live')}</span>
          </button>
          <button
            className="btn btn-primary"
            style={{ width: '100%' }}
            onClick={onOpenExport}
          >
            <Code2 size={13} />
            <span>{t('Собрать сайт (HTML / React / ZIP)', 'Export Site (HTML / React / ZIP)')}</span>
          </button>
        </div>
      </div>

      {/* Ready-made Interactive Blocks (inserted as Layer Groups / Windows!) */}
      <div className="panel-section">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <LayoutTemplate size={12} /> {t('Готовые окна и блоки', 'Interactive Blocks')}
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {SITE_BUILDER_BLOCKS.map((blk) => (
            <button
              key={blk.id}
              onClick={() => onInsertBlock(blk)}
              style={{
                textAlign: 'left',
                padding: '8px 9px',
                borderRadius: 7,
                border: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 600, fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 99,
                      background: blk.color,
                      display: 'inline-block',
                    }}
                  />
                  {blk.name}
                </span>
                <Plus size={12} color="#818cf8" />
              </div>
              <span style={{ fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                {blk.description}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Full Website Templates */}
      <div className="panel-section">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={12} /> Примеры сайтов целиком
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <button
            className="btn"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={() => onLoadSiteTemplate('interactive-web-hero')}
          >
            🔘 2 Кнопки + Цепочки + Слайдер X
          </button>
          <button
            className="btn"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={() => onLoadSiteTemplate('apple-scroll-site')}
          >
            📜 Apple Scroll-Лендинг (ScrollTrigger)
          </button>
        </div>
      </div>

      {/* ScrollTrigger & Site Build Settings */}
      <div className="panel-section" style={{ flex: 1 }}>
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--cyan)' }}>
            <ScrollText size={12} /> ScrollTrigger & Настройки
          </span>
        </div>

        <div className="prop-row">
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={cfg.scrollTrigger}
              onChange={(e) =>
                onUpdateSiteConfig({
                  scrollTrigger: e.target.checked,
                  autoPlayTimeline: e.target.checked ? false : cfg.autoPlayTimeline,
                })
              }
            />
            <span className="prop-label" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
              ScrollTrigger (Скролл крутит таймлайн!)
            </span>
          </label>
        </div>

        {cfg.scrollTrigger && (
          <>
            <div className="prop-row">
              <div className="prop-header">
                <span className="prop-label">Длина страницы скролла</span>
                <span className="prop-val">{cfg.scrollHeightVh}vh</span>
              </div>
              <input
                type="range"
                className="slider"
                min={200}
                max={900}
                step={50}
                value={cfg.scrollHeightVh}
                onChange={(e) =>
                  onUpdateSiteConfig({ scrollHeightVh: parseInt(e.target.value, 10) })
                }
              />
            </div>
            <div className="prop-row">
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={cfg.showScrollProgress}
                  onChange={(e) => onUpdateSiteConfig({ showScrollProgress: e.target.checked })}
                />
                <span className="prop-label">Полоса прогресса скролла сверху</span>
              </label>
            </div>
          </>
        )}

        <div className="prop-row">
          <span className="prop-label">{t('Режим экрана', 'Viewport Fit')}</span>
          <div className="seg-control">
            <button
              className={`seg-btn ${cfg.fitMode === 'cover' ? 'active' : ''}`}
              onClick={() => onUpdateSiteConfig({ fitMode: 'cover' })}
            >
              Cover (Весь)
            </button>
            <button
              className={`seg-btn ${cfg.fitMode === 'contain' ? 'active' : ''}`}
              onClick={() => onUpdateSiteConfig({ fitMode: 'contain' })}
            >
              Contain
            </button>
          </div>
        </div>

        <div className="prop-row" style={{ marginTop: 4 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={cfg.accessibleTextOverlay !== false}
              onChange={(e) => onUpdateSiteConfig({ accessibleTextOverlay: e.target.checked })}
            />
            <span className="prop-label">
              {t('HTML-слой текста (SEO + выделение)', 'HTML text layer (SEO & selectable)')}
            </span>
          </label>
        </div>
      </div>
    </aside>
  );
};
