import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { fmtMinutes } from '../format.js';

// ISO week key, e.g. "2026-1" - uses the ISO week-YEAR (from the same Thursday-adjusted date as the week number itself), not the
// calendar year, which can differ for the last/first few days of December/January and would otherwise let the digest double-fire
// or skip around New Year's.
function getIsoWeekKey(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-${week}`;
}

export default function WeeklyDigest() {
  const [show, setShow] = useState(false);
  const [data, setData] = useState(null);

  useEffect(() => {
    let mounted = true;
    try {
      const currentWeekKey = getIsoWeekKey(new Date());
      const storedWeek = localStorage.getItem('gj.weeklyDigestWeek');
      if (storedWeek === currentWeekKey) return; // already shown this week

      const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      window.gjallar.sessionReports().then((reports) => {
        if (!mounted) return;
        const weekRecords = reports.filter((r) => r.start >= weekAgo);
        if (weekRecords.length === 0) return;

        let totalMinutes = 0;
        const gameStats = {};
        let longestSession = { minutes: -1, name: '' };
        weekRecords.forEach((r) => {
          totalMinutes += r.minutes;
          if (!gameStats[r.key]) gameStats[r.key] = { name: r.name, minutes: 0 };
          gameStats[r.key].minutes += r.minutes;
          if (r.minutes > longestSession.minutes) longestSession = { minutes: r.minutes, name: r.name };
        });
        const topGame = Object.values(gameStats).reduce((a, b) => (a.minutes > b.minutes ? a : b));

        setData({ sessionCount: weekRecords.length, totalMinutes, topGame, longestSession });
        try { localStorage.setItem('gj.weeklyDigestWeek', currentWeekKey); } catch {}
        setShow(true);
      }).catch(() => {});
    } catch {}
    return () => { mounted = false; };
  }, []);

  if (!show || !data) return null;

  return (
    <AnimatePresence>
      {show && (
        <motion.div className="scrim" onClick={() => setShow(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className="sheet glass" style={{ width: 640, padding: 32, maxWidth: '90vw' }}
            initial={{ opacity: 0, y: 40, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 40, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 240, damping: 24 }} onClick={(e) => e.stopPropagation()}>
            <div className="section-head" style={{ marginTop: 0 }}>
              <span className="rune">ᚹ</span>
              <h2>Your week in gaming</h2>
              <div className="line" />
            </div>
            <p style={{ margin: '16px 0', opacity: 0.8 }}>
              You played {data.sessionCount} session{data.sessionCount === 1 ? '' : 's'} across the last week.{' '}
              {data.topGame.name} was your main game.
            </p>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(3,1fr)', gap: 12, margin: '16px 0' }}>
              <div className="glass stat">
                <div className="n">{fmtMinutes(data.totalMinutes)}</div>
                <div className="l">Total time</div>
              </div>
              <div className="glass stat">
                <div className="n">{fmtMinutes(data.topGame.minutes)}</div>
                <div className="l">{data.topGame.name.slice(0, 20)}</div>
              </div>
              <div className="glass stat">
                <div className="n">{fmtMinutes(data.longestSession.minutes)}</div>
                <div className="l">{data.longestSession.name.slice(0, 20)}</div>
              </div>
            </div>
            <button className="btn" onClick={() => setShow(false)}>Close</button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
