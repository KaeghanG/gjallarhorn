import React from 'react';
import Sparkline from './Sparkline.jsx';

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

  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 10 }}>Performance over time</div>
      <Sparkline title="Average GPU temp per session (°C)" points={usable.map((r) => ({ v: r.summary.avgTemp }))} color="#ff9a5c" minSpan={30} />
      {hasPower && <Sparkline title="Average power draw per session (W)" points={usable.map((r) => ({ v: r.summary.avgPower }))} color="#3cf2b0" />}
      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>Each point is one play session, oldest to newest.</p>
    </div>
  );
}
