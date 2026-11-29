import React from 'react';

function lineSvg({ title, points, color }) {
  const W = 600, H = 140, pad = 28;
  const vals = points.map((p) => p.v);
  const yMin = Math.floor(Math.min(...vals) / 5) * 5;
  const yMax = Math.max(...vals, yMin + 5);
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

export default function PerfTrend({ reports }) {
  if (!reports || reports.length === 0) return null;

  const sorted = [...reports].sort((a, b) => a.start - b.start);
  const usable = sorted.filter((r) => r.summary.avgTemp != null);

  if (usable.length < 3) {
    return (
      <div>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Performance over time</div>
        <p className="muted" style={{ fontStyle: 'italic' }}>Not enough session history yet to show a performance trend (needs at least 3 sessions with GPU data).</p>
      </div>
    );
  }

  const hasPower = usable.every((r) => r.summary.avgPower != null);
  const tempPoints = usable.map((r) => ({ v: r.summary.avgTemp }));
  const powerPoints = hasPower ? usable.map((r) => ({ v: r.summary.avgPower })) : [];

  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 10 }}>Performance over time</div>
      {lineSvg({ title: 'Average GPU temp per session (°C)', points: tempPoints, color: '#ff9a5c' })}
      {hasPower && lineSvg({ title: 'Average power draw per session (W)', points: powerPoints, color: '#3cf2b0' })}
      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>Each point is one play session, oldest to newest.</p>
    </div>
  );
}
