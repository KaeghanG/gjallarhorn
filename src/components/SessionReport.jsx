import React from 'react';
import { Dialog } from './ui.jsx';
import Sparkline from './Sparkline.jsx';

const fmtMin = (ms) => {
  const m = Math.round(ms / 60000);
  return m < 1 ? '< 1 min' : `${m} min`;
};

const fmtDate = (ms) => new Date(ms).toLocaleString();

export default function SessionReport({ report, onClose }) {
  if (!report) return null;
  const s = report.summary || {};
  const samples = report.samples || [];
  const enough = samples.length >= 2;
  const maxT = s.maxTemp || 0;

  return (
    <Dialog onClose={onClose} width={760} maxWidth="90vw" sheetStyle={{ padding: 32 }}>
        <div className="section-head" style={{ marginTop: 0 }}>
          <span className="rune">ᛊ</span>
          <h2>Session report</h2>
          <div className="line" />
        </div>

        <p style={{ margin: '8px 0 16px', color: 'var(--muted)' }}>
          <b>{report.name}</b> &middot; {fmtDate(report.start)} &middot; {fmtMin(report.minutes * 60000)}
        </p>

        {enough ? (
          <>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 8 }}>
              <div className="glass stat">
                <div className="n">{s.avgTemp?.toFixed(1) ?? '--'}</div>
                <div className="l">avg temp &deg;C</div>
              </div>
              <div className="glass stat">
                <div className="n">{maxT.toFixed(1)}</div>
                <div className="l">max temp &deg;C</div>
              </div>
              <div className="glass stat">
                <div className="n">{s.avgUtil?.toFixed(1) ?? '--'}</div>
                <div className="l">avg GPU load %</div>
              </div>
              <div className="glass stat">
                <div className="n">{s.avgPower?.toFixed(1) ?? '--'}</div>
                <div className="l">avg power W</div>
              </div>
            </div>

            <Sparkline title="GPU temperature °C" points={samples.filter((s) => Number.isFinite(s.temp)).map((s) => ({ v: s.temp }))} color="#ff9a5c" minSpan={30} />
            <Sparkline title="GPU load %" points={samples.filter((s) => Number.isFinite(s.util)).map((s) => ({ v: s.util }))} color="#3cf2b0" />

            <p style={{ marginTop: 20, color: 'var(--muted)', fontStyle: 'italic' }}>
              {maxT >= 87
                ? 'Your GPU ran hot this session (87 °C or more). An FPS cap (see the Optimizer) or better airflow, or a cooling pad on a laptop, will help.'
                : 'Temps looked healthy — no thermal concerns.'}
            </p>
          </>
        ) : (
          <p style={{ color: 'var(--muted)', fontStyle: 'italic', marginTop: 12 }}>Not enough data (the game ran under a minute).</p>
        )}
    </Dialog>
  );
}
