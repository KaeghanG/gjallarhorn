import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export default function ShortcutSheet({ open, onClose }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className="sheet glass" style={{ width: 640, padding: 32, maxWidth: '90vw', maxHeight: '80vh', overflowY: 'auto' }}
            initial={{ opacity: 0, y: 40, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 40, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 240, damping: 24 }} onClick={(e) => e.stopPropagation()}>
            <div className="section-head" style={{ marginTop: 0 }}>
              <span className="rune">ᛉ</span>
              <h2>Keyboard & controller shortcuts</h2>
              <div className="line" />
            </div>

            <div className="eyebrow" style={{ marginBottom: 8, marginTop: 18 }}>General</div>
            {[
              { label: 'Open command palette', keys: ['Ctrl / ⌘', 'K'] },
              { label: 'Show this shortcuts sheet', keys: ['?'] },
              { label: 'Close any open dialog or overlay', keys: ['Esc'] },
            ].map((item, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: i === 2 ? 'none' : '1px solid var(--line)' }}>
                <span>{item.label}</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  {item.keys.map((k, j) => (
                    <kbd key={j} style={{ background: 'var(--panel-2, #1a1f2e)', border: '1px solid var(--line)', borderRadius: 6, padding: '3px 8px', fontSize: 12, fontFamily: 'ui-monospace, monospace' }}>{k}</kbd>
                  ))}
                </div>
              </div>
            ))}

            <div className="eyebrow" style={{ marginBottom: 8, marginTop: 18 }}>Controller</div>
            {[
              { label: 'Open Couch mode (hold both ~0.7s)', keys: ['Select', 'Start'] },
              { label: 'Open in-game menu while running (hold)', keys: ['Back', 'Start'] },
              { label: 'Navigate couch mode menus', keys: ['D-pad'] },
              { label: 'Confirm / select in couch mode', keys: ['A'] },
              { label: 'Back / cancel in couch mode', keys: ['B'] },
            ].map((item, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: i === 4 ? 'none' : '1px solid var(--line)' }}>
                <span>{item.label}</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  {item.keys.map((k, j) => (
                    <kbd key={j} style={{ background: 'var(--panel-2, #1a1f2e)', border: '1px solid var(--line)', borderRadius: 6, padding: '3px 8px', fontSize: 12, fontFamily: 'ui-monospace, monospace' }}>{k}</kbd>
                  ))}
                </div>
              </div>
            ))}

            <div className="muted" style={{ fontSize: 12, marginTop: 20 }}>Press Esc or click outside to close.</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
