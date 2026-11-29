import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Gem, RefreshCw, Trophy } from 'lucide-react';
import { PageHead } from '../components/ui.jsx';

export default function Achievements() {
  const [data, setData] = useState(null);
  const [progress, setProgress] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [err, setErr] = useState('');
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = (force) => {
    setScanning(true); setErr('');
    window.gjallar.rarestUnclaimed(force).then((r) => { if (mounted.current) { setData(r); setScanning(false); setProgress(null); } })
      .catch((e) => { if (mounted.current) { setErr(e.message); setScanning(false); setProgress(null); } });
  };
  useEffect(() => {
    load(false);
    return window.gjallar.onAchProgress(setProgress);
  }, []);

  return (
    <div className="page">
      <PageHead eyebrow="Achievement hunting" title="Rarest unclaimed" sub="The hardest achievements across your whole Steam library that you haven't earned yet." />
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
        <button className="btn sm" disabled={scanning} onClick={() => load(true)}>
          <RefreshCw size={13} className={scanning ? 'spin' : ''} />{scanning ? 'Scanning…' : 'Rescan library'}
        </button>
        {data?.scannedAt && (
          <span className="muted" style={{ fontSize: 12.5 }}>
            Last scanned {new Date(data.scannedAt).toLocaleString()} · {data.gamesTotal} Steam games checked
            {data.gamesFailed > 0 && ` (${data.gamesFailed} couldn't be checked)`}
          </span>
        )}
        {scanning && progress && <span className="muted" style={{ fontSize: 12.5 }}>Checking game {progress.scanned} of {progress.total}…</span>}
      </div>

      {err && <p className="err">{err}</p>}
      {!data && !err && <div className="skeleton" style={{ height: 300 }} />}

      {data && data.items.length === 0 && !scanning && (
        <p className="muted" style={{ fontStyle: 'italic' }}>No locked achievements with a known rarity found — either you've earned everything, or no Steam Web API key is set in Settings → Store accounts.</p>
      )}

      {data && data.items.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {data.items.map((a, i) => (
            <motion.div key={`${a.gameKey}-${a.id}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 20) * 0.02 }}
              className="panel" style={{ display: 'flex', gap: 14, alignItems: 'center', padding: 12 }}>
              {a.iconGray ? <img src={a.iconGray} alt="" style={{ width: 48, height: 48, borderRadius: 8, flexShrink: 0 }} /> : <Trophy size={28} />}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 14, display: 'flex', gap: 6, alignItems: 'center' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.hidden ? 'Hidden achievement' : a.name}</span>
                  <span className="tag gold"><Gem size={10} />{a.globalPct.toFixed(1)}%</span>
                </div>
                <div className="muted" style={{ fontSize: 12.5 }}>{a.gameName}</div>
                {!a.hidden && a.desc && <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{a.desc}</div>}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
