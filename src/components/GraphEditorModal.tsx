import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';

interface GraphEditorModalProps {
  bezier: [number, number, number, number];
  onChange: (next: [number, number, number, number]) => void;
  onClose: () => void;
}

const PRESETS: Array<{ label: string; value: [number, number, number, number] }> = [
  { label: 'Apple Smooth', value: [0.22, 1, 0.36, 1] },
  { label: 'Ease In-Out', value: [0.45, 0, 0.55, 1] },
  { label: 'Snappy Out', value: [0.16, 1, 0.3, 1] },
  { label: 'Overshoot', value: [0.34, 1.56, 0.64, 1] },
  { label: 'Anticipate', value: [0.68, -0.55, 0.27, 1.55] },
  { label: 'Linear', value: [0, 0, 1, 1] },
];

export const GraphEditorModal: React.FC<GraphEditorModalProps> = ({
  bezier,
  onChange,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<1 | 2 | null>(null);
  const [x1, y1, x2, y2] = bezier;

  const pad = 42;
  const size = 220;
  const toX = (nx: number) => pad + nx * size;
  const toY = (ny: number) => pad + (1 - ny) * size;

  const updatePoint = (clientX: number, clientY: number, which: 1 | 2) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left - pad) / size));
    const ny = Math.max(-0.6, Math.min(1.6, 1 - (clientY - rect.top - pad) / size));
    const rx = +nx.toFixed(2);
    const ry = +ny.toFixed(2);
    if (which === 1) onChange([rx, ry, x2, y2]);
    else onChange([x1, y1, rx, ry]);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 380 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>Graph Editor (Кривая Безье)</span>
          <button className="icon-mini" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ alignItems: 'center' }}>
          <svg
            ref={svgRef}
            width={size + pad * 2}
            height={size + pad * 2}
            style={{
              background: '#07080d',
              borderRadius: 10,
              border: '1px solid var(--border)',
              cursor: dragging ? 'grabbing' : 'default',
            }}
            onMouseMove={(e) => {
              if (dragging) updatePoint(e.clientX, e.clientY, dragging);
            }}
            onMouseUp={() => setDragging(null)}
            onMouseLeave={() => setDragging(null)}
          >
            {/* Grid */}
            {[0, 0.25, 0.5, 0.75, 1].map((g) => (
              <g key={g}>
                <line
                  x1={toX(g)}
                  y1={pad}
                  x2={toX(g)}
                  y2={pad + size}
                  stroke="rgba(255,255,255,0.06)"
                />
                <line
                  x1={pad}
                  y1={toY(g)}
                  x2={pad + size}
                  y2={toY(g)}
                  stroke="rgba(255,255,255,0.06)"
                />
              </g>
            ))}

            {/* Linear diagonal reference */}
            <line
              x1={toX(0)}
              y1={toY(0)}
              x2={toX(1)}
              y2={toY(1)}
              stroke="rgba(255,255,255,0.14)"
              strokeDasharray="4 4"
            />

            {/* Handle arms */}
            <line
              x1={toX(0)}
              y1={toY(0)}
              x2={toX(x1)}
              y2={toY(y1)}
              stroke="#38bdf8"
              strokeWidth={1.5}
            />
            <line
              x1={toX(1)}
              y1={toY(1)}
              x2={toX(x2)}
              y2={toY(y2)}
              stroke="#ec4899"
              strokeWidth={1.5}
            />

            {/* Cubic Bezier curve */}
            <path
              d={`M ${toX(0)} ${toY(0)} C ${toX(x1)} ${toY(y1)}, ${toX(x2)} ${toY(y2)}, ${toX(1)} ${toY(1)}`}
              fill="none"
              stroke="#818cf8"
              strokeWidth={3}
            />

            {/* Endpoints */}
            <circle cx={toX(0)} cy={toY(0)} r={4} fill="#94a3b8" />
            <circle cx={toX(1)} cy={toY(1)} r={4} fill="#94a3b8" />

            {/* Draggable Control Point 1 */}
            <circle
              cx={toX(x1)}
              cy={toY(y1)}
              r={8}
              fill="#38bdf8"
              stroke="#fff"
              strokeWidth={2}
              style={{ cursor: 'grab' }}
              onMouseDown={(e) => {
                e.stopPropagation();
                setDragging(1);
              }}
            />

            {/* Draggable Control Point 2 */}
            <circle
              cx={toX(x2)}
              cy={toY(y2)}
              r={8}
              fill="#ec4899"
              stroke="#fff"
              strokeWidth={2}
              style={{ cursor: 'grab' }}
              onMouseDown={(e) => {
                e.stopPropagation();
                setDragging(2);
              }}
            />
          </svg>

          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              color: 'var(--text-secondary)',
            }}
          >
            cubic-bezier({x1.toFixed(2)}, {y1.toFixed(2)}, {x2.toFixed(2)}, {y2.toFixed(2)})
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 6,
              width: '100%',
            }}
          >
            {PRESETS.map((p) => (
              <button
                key={p.label}
                className="btn btn-sm"
                onClick={() => onChange(p.value)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
