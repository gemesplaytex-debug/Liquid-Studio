import React, { useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  Copy,
  Diamond,
  Droplets,
  Eye,
  EyeOff,
  Film,
  FolderPlus,
  Heart,
  Hexagon,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  PenTool,
  Pill,
  Shapes,
  Square,
  Star,
  Trash2,
  Type,
  Unlock,
  Zap,
} from 'lucide-react';
import { Layer, LayerGroup, ShapeKind } from '../types';
import { BUILTIN_SVGS, svgMarkupToDataUrl } from '../engine/presets';
import { useLang } from '../i18n';

interface LeftSidebarProps {
  layers: Layer[];
  groups: LayerGroup[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onAddShape: (kind: ShapeKind) => void;
  onAddText: () => void;
  onAddImage: (src: string, name: string) => void;
  onAddVideo: (src: string, name: string) => void;
  onAddSvg: (svgDataUrl: string, name: string) => void;
  onCreateGroup: () => void;
  onToggleGroupCollapse: (groupId: string) => void;
  onToggleGroupVisible: (groupId: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onToggleVisible: (id: string) => void;
  onToggleLock: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = React.memo(({
  layers,
  groups,
  selectedId,
  onSelect,
  onAddShape,
  onAddText,
  onAddImage,
  onAddVideo,
  onAddSvg,
  onCreateGroup,
  onToggleGroupCollapse,
  onToggleGroupVisible,
  onDeleteGroup,
  onToggleVisible,
  onToggleLock,
  onDuplicate,
  onDelete,
}) => {
  const imgInputRef = useRef<HTMLInputElement>(null);
  const vidInputRef = useRef<HTMLInputElement>(null);
  const svgInputRef = useRef<HTMLInputElement>(null);
  const { t } = useLang();

  const handleImgChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onAddImage(reader.result, file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleVidChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    onAddVideo(url, file.name.replace(/\.[^.]+$/, ''));
    e.target.value = '';
  };

  const handleSvgChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = svgMarkupToDataUrl(reader.result);
        onAddSvg(dataUrl, file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const renderLayerItem = (layer: Layer) => {
    const isSel = layer.id === selectedId;
    const isInteractive = layer.interaction && layer.interaction.trigger !== 'none';
    const parentLayer = layer.parentId ? layers.find((x) => x.id === layer.parentId) : null;

    return (
      <div
        key={layer.id}
        className={`layer-item ${isSel ? 'selected' : ''}`}
        style={parentLayer ? { paddingLeft: 18 } : undefined}
        onClick={() => onSelect(layer.id)}
      >
        <span style={{ color: 'var(--text-secondary)', display: 'flex' }}>
          {layer.type === 'text' ? (
            <Type size={13} />
          ) : layer.type === 'svg' ? (
            <Shapes size={13} color="#38bdf8" />
          ) : layer.type === 'image' ? (
            <ImageIcon size={13} />
          ) : layer.type === 'video' ? (
            <Film size={13} />
          ) : (
            <Circle size={13} />
          )}
        </span>

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <span className="layer-name">{layer.name}</span>
          {parentLayer && (
            <span
              style={{
                fontSize: 9,
                color: 'var(--accent-bright)',
                display: 'flex',
                alignItems: 'center',
                gap: 3,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              <Link2 size={9} /> {parentLayer.name}
            </span>
          )}
        </div>

        {isInteractive && (
          <span title={`Триггер: ${layer.interaction.trigger}`} style={{ color: 'var(--amber)', display: 'flex' }}>
            <Zap size={11} />
          </span>
        )}

        {layer.type === 'shape' && layer.mergeGroup > 0 && (
          <span className="layer-badge" title={`Группа слипания ${layer.mergeGroup}`}>
            G{layer.mergeGroup}
          </span>
        )}

        <div className="layer-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="icon-mini"
            onClick={() => onToggleVisible(layer.id)}
            title={layer.visible ? 'Скрыть' : 'Показать'}
          >
            {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
          </button>
          <button
            className="icon-mini"
            onClick={() => onToggleLock(layer.id)}
            title={layer.locked ? 'Разблокировать' : 'Заблокировать'}
          >
            {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
          </button>
          <button
            className="icon-mini"
            onClick={() => onDuplicate(layer.id)}
            title="Дублировать (Ctrl+D)"
          >
            <Copy size={12} />
          </button>
          <button
            className="icon-mini"
            onClick={() => onDelete(layer.id)}
            title="Удалить (Del)"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    );
  };

  const ungroupedLayers = [...layers].reverse().filter((l) => !l.groupId || !groups.some((g) => g.id === l.groupId));

  return (
    <aside className="panel left-panel">
      <div className="panel-section">
        <div className="section-title">
          <span>{t('Фигуры & Медиа', 'Shapes & Media')}</span>
        </div>
        <div className="shape-grid">
          <button className="shape-btn" onClick={() => onAddShape('rect')}>
            <Square size={14} />
            <span>{t('Квадрат', 'Rect')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('circle')}>
            <Circle size={14} />
            <span>{t('Круг', 'Circle')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('capsule')}>
            <Pill size={14} />
            <span>{t('Капсула', 'Capsule')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('squircle')}>
            <Square size={14} style={{ borderRadius: 5 }} />
            <span>Squircle</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('polygon')}>
            <Hexagon size={14} />
            <span>{t('Полигон', 'Polygon')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('star')}>
            <Star size={14} />
            <span>{t('Звезда', 'Star')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('ring')}>
            <CircleDot size={14} />
            <span>{t('Кольцо', 'Ring')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('heart')}>
            <Heart size={14} />
            <span>{t('Сердце', 'Heart')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('diamond')}>
            <Diamond size={14} />
            <span>{t('Искра', 'Sparkle')}</span>
          </button>
          <button className="shape-btn" onClick={() => onAddShape('blob')}>
            <Droplets size={14} />
            <span>{t('Блоб', 'Blob')}</span>
          </button>
          <button
            className="shape-btn"
            onClick={() => onAddShape('custom-poly')}
            title={t('Свободная фигура с перетаскиваемыми точками (Pen Tool)', 'Freeform editable polygon (Pen Tool)')}
          >
            <PenTool size={14} />
            <span>Pen</span>
          </button>
          <button className="shape-btn" onClick={onAddText}>
            <Type size={14} />
            <span>{t('Текст', 'Text')}</span>
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, marginTop: 6 }}>
          <button
            className="btn btn-sm"
            style={{ width: '100%', height: 26, padding: '0 4px' }}
            onClick={() => imgInputRef.current?.click()}
            title={t('Добавить фото-слой', 'Add image layer')}
          >
            <ImageIcon size={12} />
            <span>{t('Фото', 'Image')}</span>
          </button>
          <button
            className="btn btn-sm"
            style={{ width: '100%', height: 26, padding: '0 4px' }}
            onClick={() => vidInputRef.current?.click()}
            title={t('Добавить видео-слой', 'Add video layer')}
          >
            <Film size={12} />
            <span>{t('Видео', 'Video')}</span>
          </button>
          <button
            className="btn btn-sm btn-accent-soft"
            style={{ width: '100%', height: 26, padding: '0 4px' }}
            onClick={() => svgInputRef.current?.click()}
            title={t('Импортировать .svg логотип в Жидкое стекло', 'Import .svg logo as Liquid Glass')}
          >
            <Shapes size={12} />
            <span>SVG</span>
          </button>
        </div>

        <select
          className="select"
          style={{ width: '100%', height: 25, fontSize: 11, marginTop: 5 }}
          value=""
          onChange={(e) => {
            const item = BUILTIN_SVGS.find((s) => s.id === e.target.value);
            if (item) onAddSvg(svgMarkupToDataUrl(item.markup), `SVG ${item.name}`);
          }}
        >
          <option value="" disabled>
            {t('+ Встроенная SVG-иконка в стекло...', '+ Built-in Glass SVG icon...')}
          </option>
          {BUILTIN_SVGS.map((s) => (
            <option key={s.id} value={s.id}>
              ✦ {s.name} (Liquid Glass SVG)
            </option>
          ))}
        </select>

        <input
          ref={imgInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleImgChange}
        />
        <input
          ref={vidInputRef}
          type="file"
          accept="video/*"
          style={{ display: 'none' }}
          onChange={handleVidChange}
        />
        <input
          ref={svgInputRef}
          type="file"
          accept=".svg,image/svg+xml"
          style={{ display: 'none' }}
          onChange={handleSvgChange}
        />
      </div>

      {/* Layers organized into collapsible Windows / Groups */}
      <div className="panel-section" style={{ flex: 1 }}>
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Layers size={12} /> {t('Окна и Слои', 'Layers')} ({layers.length})
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              className="btn btn-sm btn-accent-soft"
              onClick={onCreateGroup}
              title={t('Создать новое окно-группу для слоёв', 'Create layer group')}
            >
              <FolderPlus size={11} />
              <span>{t('Окно', 'Group')}</span>
            </button>
            {selectedId && (
              <button
                className="btn btn-sm"
                onClick={() => onSelect(null)}
                title={t('Настройки фона, камеры и пост-эффектов', 'Scene background, camera & FX')}
              >
                {t('Фон', 'Scene')}
              </button>
            )}
          </div>
        </div>

        <div className="layer-list" style={{ gap: 6 }}>
          {/* Collapsible Layer Windows */}
          {groups.map((grp) => {
            const grpLayers = [...layers].reverse().filter((l) => l.groupId === grp.id);
            return (
              <div
                key={grp.id}
                style={{
                  borderRadius: 7,
                  border: '1px solid var(--border)',
                  background: 'rgba(255,255,255,0.02)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '5px 7px',
                    background: 'rgba(255,255,255,0.03)',
                    cursor: 'pointer',
                  }}
                  onClick={() => onToggleGroupCollapse(grp.id)}
                >
                  {grp.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 99,
                      background: grp.color,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      flex: 1,
                      fontSize: 11,
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      opacity: grp.visible ? 1 : 0.45,
                    }}
                  >
                    {grp.name} ({grpLayers.length})
                  </span>
                  <div style={{ display: 'flex', gap: 2 }} onClick={(e) => e.stopPropagation()}>
                    <button
                      className="icon-mini"
                      onClick={() => onToggleGroupVisible(grp.id)}
                      title="Скрыть / Показать всё окно"
                    >
                      {grp.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                    </button>
                    <button
                      className="icon-mini"
                      onClick={() => onDeleteGroup(grp.id)}
                      title="Удалить окно (слои останутся)"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {!grp.collapsed && (
                  <div style={{ padding: '4px 4px 5px 6px', display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {grpLayers.length === 0 ? (
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '3px 6px' }}>
                        Пусто — выбери слой и назначь ему это окно справа
                      </div>
                    ) : (
                      grpLayers.map(renderLayerItem)
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Ungrouped layers */}
          {ungroupedLayers.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              {groups.length > 0 && (
                <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '2px 4px' }}>
                  Без окна ({ungroupedLayers.length})
                </div>
              )}
              {ungroupedLayers.map(renderLayerItem)}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
});
