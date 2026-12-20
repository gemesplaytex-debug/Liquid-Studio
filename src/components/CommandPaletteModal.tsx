import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useLang } from '../i18n';

export interface CommandItem {
  id: string;
  labelRu: string;
  labelEn: string;
  categoryRu: string;
  categoryEn: string;
  keywords?: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteModalProps {
  commands: CommandItem[];
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  commands,
  onClose,
}) => {
  const { lang, t } = useLang();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => {
      const hay = `${c.labelRu} ${c.labelEn} ${c.categoryRu} ${c.categoryEn} ${c.keywords ?? ''}`.toLowerCase();
      return q.split(/\s+/).every((part) => hay.includes(part));
    });
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const execute = (item: CommandItem) => {
    onClose();
    item.run();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 540, maxHeight: '72vh' }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
          } else if (e.key === 'Enter' && filtered[activeIdx]) {
            e.preventDefault();
            execute(filtered[activeIdx]);
          }
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <Search size={14} color="var(--text-muted)" />
          <input
            ref={inputRef}
            className="input"
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              padding: 0,
              fontSize: 13,
              outline: 'none',
            }}
            placeholder={t(
              'Поиск команд... (фигуры, текст медиа-маска, стекло, экспорт, экраны)',
              'Search commands... (shapes, text media mask, glass preset, export, screens)'
            )}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="icon-mini" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div
          style={{
            overflowY: 'auto',
            padding: 6,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
              {t('Ничего не найдено', 'No matching commands')}
            </div>
          ) : (
            filtered.map((cmd, idx) => {
              const active = idx === activeIdx;
              return (
                <button
                  key={cmd.id}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => execute(cmd)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '7px 10px',
                    borderRadius: 5,
                    border: 'none',
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: 'inherit',
                    fontSize: 12,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        fontSize: 9.5,
                        padding: '1px 5px',
                        borderRadius: 3,
                        background: 'var(--bg-root)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                        minWidth: 64,
                        textAlign: 'center',
                      }}
                    >
                      {lang === 'en' ? cmd.categoryEn : cmd.categoryRu}
                    </span>
                    <span style={{ fontWeight: active ? 600 : 400, color: 'var(--text-primary)' }}>
                      {lang === 'en' ? cmd.labelEn : cmd.labelRu}
                    </span>
                  </span>
                  {cmd.shortcut && (
                    <kbd
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 10,
                        padding: '1px 5px',
                        borderRadius: 3,
                        background: 'var(--bg-root)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {cmd.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
