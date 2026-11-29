import React from 'react';

// Shared small line chart (one point per sample or per session) with grid lines, axis labels and dots.
// Used by SessionReport (within-session temp/load) and PerfTrend (per-session averages across history) -
// they used to each carry a near-identical copy of this; keep them in sync by editing only this one.
export default function Sparkline({ title, points, color, minSpan = 5 }) {
  if (!points || points.length < 2) return null;
  const W = 600, H = 140, pad = 28;
  const vals = points.map((p) => p.v);
  const yMin = Math.floor(Math.min(...vals) / 5) * 5;
  // A minSpan floor (e.g. for GPU temp, which idles in a narrow band) keeps small, healthy fluctuations from
  // being stretched to fill the chart and looking like a dramatic swing.
  const yMax = Math.max(...vals, yMin + minSpan);
  const n = points.length;
  const x = (i) => pad + (i / (n - 1)) * (W - pad * 2);
  const y = (v) => pad + ((yMax - v) / (yMax - yMin || 1)) * (H - pad * 2);

  const gridLines = Array.from({ length: 4 }).map((_, i) => {
    const val = yMin + (i / 3) * (yMax - yMin);
    const yPos = y(val);
    return (
      <g key={i}>
        <line x1={pad} y1={yPos} x2={W - pad} y2={yPos} stroke="var(--muted)" strokeWidth="0.5" opacity="0.3" />
        <text x={pad - 4} y={yPos + 3} textAnchor="end" fill="var(--muted)" fontSize="10">{val.toFixed(1)}</text>
      </g>
    );
  });

  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const dots = points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.v)} r="2.5" fill={color} />);

  return (
    <div style={{ marginTop: 20 }}>
      <div className="eyebrow" style={{ marginBottom: 4 }}>{title}</div>
      <svg viewBox={`0 ${pad - 8} ${W} ${H - pad + 8}`} style={{ width: '100%', height: 130, display: 'block' }}>
        {gridLines}
        <path d={pathD} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        {dots}
      </svg>
    </div>
  );
}
