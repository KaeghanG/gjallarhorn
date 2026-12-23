import React, { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sky, TitleBar, Sidebar } from './components/Shell.jsx';
import { ToastProvider, useToast } from './components/ui.jsx';
import { gamesByIds, money, setRegion, getRegion } from './api.js';
import Home from './pages/Home.jsx';
import Library from './pages/Library.jsx';
import { applyFonts } from './data/fonts.js';
import ThemeBackground from './components/ThemeBackground.jsx';
import Splash from './components/couch/Splashes.jsx';
import CouchSplash from './components/couch/CouchSplash.jsx';
import ChatInvites from './components/ChatInvites.jsx';
import ShortcutSheet from './components/ShortcutSheet.jsx';
import WeeklyDigest from './components/WeeklyDigest.jsx';
import { DesktopLaunch } from './components/LaunchScreen.jsx';
import usePadCombo from './usePadCombo.js';

const StorePage = lazy(() => import('./pages/Store.jsx'));
const Emulators = lazy(() => import('./pages/Emulators.jsx'));
const Wishlist = lazy(() => import('./pages/Wishlist.jsx'));
const SettingsPage = lazy(() => import('./pages/Settings.jsx'));
const FriendsPage = lazy(() => import('./pages/Friends.jsx'));
const AchievementsPage = lazy(() => import('./pages/Achievements.jsx'));
const WorkshopPage = lazy(() => import('./pages/Workshop.jsx'));
const ReportsPage = lazy(() => import('./pages/Reports.jsx'));
const DownloadsPage = lazy(() => import('./pages/Downloads.jsx'));
const GameDetail = lazy(() => import('./pages/GameDetail.jsx'));
const Retro = lazy(() => import('./pages/Retro.jsx'));
const Controllers = lazy(() => import('./pages/Controllers.jsx'));
const Storage = lazy(() => import('./pages/Storage.jsx'));
const Roulette = lazy(() => import('./components/Roulette.jsx'));
const SessionReport = lazy(() => import('./components/SessionReport.jsx'));
const Welcome = lazy(() => import('./components/Welcome.jsx'));
const CommandPalette = lazy(() => import('./components/CommandPalette.jsx'));
const CouchMode = lazy(() => import('./components/CouchMode.jsx'));
const ShotsPage = lazy(() => import('./pages/Screenshots.jsx'));
const Bundles = lazy(() => import('./pages/Bundles.jsx'));

const pageAnim = {
  initial: { opacity: 0, y: 18, filter: 'blur(10px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { type: 'spring', stiffness: 170, damping: 24 } },
  exit: { opacity: 0, y: -10, filter: 'blur(8px)', transition: { duration: 0.18 } },
};

function Inner() {
  const toast = useToast();
  const [page, setPage] = useState('home');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState(null); // { steamAppID?, gameID?, title?, thumb? }
  const [settings, setSettings] = useState(null);
  // The splash must cover the very first paint, before settings arrive from the main process: remember the chosen style locally.
  const cachedStyle = (() => { try { return localStorage.getItem('gj.splashStyle'); } catch { return null; } })();
  const [introOn, setIntroOn] = useState(() => !new URLSearchParams(location.search).has('overlay') && !new URLSearchParams(location.search).has('quick')); // app-start intro (not for the in-game menu / quick launcher windows)
  const introStyle = settings ? (settings.splashStyle || 'bifrost') : (cachedStyle || 'bifrost');
  useEffect(() => { if (settings) { try { localStorage.setItem('gj.splashStyle', settings.splashStyle || 'bifrost'); } catch {} } }, [settings?.splashStyle]); // eslint-disable-line
  const [library, setLibrary] = useState({ loading: true, games: [] });
  const checked = useRef(false);

  const refreshLibrary = useCallback(() => {
    setLibrary((l) => ({ ...l, loading: true }));
    return window.gjallar.scanLibrary().then(
      (games) => setLibrary({ loading: false, games }),
      (e) => { setLibrary({ loading: false, games: [] }); toast({ kind: 'bad', title: 'Library scan failed', body: e.message }); }
    );
  }, [toast]);

  const saveSettings = useCallback(async (patch) => {
    const next = await window.gjallar.setSettings(patch);
    setSettings((s) => ({ ...next, detectedRegion: s?.detectedRegion }));
    return next;
  }, []);

  // Region must be known before any page fetches prices.
  const [region, setRegionState] = useState(null);
  useEffect(() => {
    Promise.all([window.gjallar.getSettings(), window.gjallar.detectRegion().catch(() => 'US')]).then(([s, detected]) => {
      setRegion(s.region || detected);
      setRegionState(getRegion());
      setSettings({ ...s, detectedRegion: detected });
    });
    refreshLibrary();
  }, [refreshLibrary]);
  useEffect(() => {
    if (!settings) return;
    const want = (settings.region || settings.detectedRegion || 'US').toUpperCase();
    if (want !== region) { setRegion(want); setRegionState(want); }
  }, [settings?.region]);

  // Wishlist price alerts on startup.
  useEffect(() => {
    if (!settings?.wishlist?.length || checked.current) return;
    checked.current = true;
    const wl = settings.wishlist;
    gamesByIds(wl.map((w) => w.gameID).slice(0, 25))
      .then((res) => {
        const drops = [];
        const next = wl.map((w) => {
          const r = res[w.gameID];
          if (!r) return w;
          const now = Math.min(...r.deals.map((d) => Number(d.price)));
          if (w.lastPrice != null && now < Number(w.lastPrice) - 0.009) drops.push(`${w.title}: ${money(w.lastPrice)} → ${money(now)}`);
          else if (w.targetPrice != null && now <= w.targetPrice) drops.push(`${w.title} is ${money(now)} (your target: ${money(w.targetPrice)})`);
          return { ...w, lastPrice: now };
        });
        saveSettings({ wishlist: next });
        if (drops.length) {
          toast({ kind: 'ok', title: 'Price drop on your wishlist!', body: drops.join(' · '), ms: 10000 });
          window.gjallar.notify('Gjallarhorn: price drop', drops.join('\n'));
        }
      })
      .catch(() => {});
  }, [settings, saveSettings, toast]);

  // DLC price-drop watcher: once a day, sample a few owned Steam games and flag any DLC that's currently on sale and not already owned.
  const dlcChecked = useRef(false);
  useEffect(() => {
    if (!settings || !library.games.length || dlcChecked.current) return;
    // A base game's appid is never the same as its DLC's appid, so checking a DLC id against installed-game appids can never exclude
    // owned DLC - the only real way to know is the account's own owned-apps list, which needs a Web API key + SteamID.
    if (!settings.steamKey || !settings.steamId) return;
    if (Date.now() - (settings.dlcCheckedAt || 0) < 20 * 60 * 60 * 1000) return;
    dlcChecked.current = true;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      const cc = (settings.region || settings.detectedRegion || 'US').toLowerCase();
      const steamGames = library.games.filter((g) => g.source === 'steam' && g.appid).sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 8);
      const dlcAppids = new Set();
      for (const g of steamGames) {
        try {
          const r = await window.gjallar.fetchJson(`https://store.steampowered.com/api/appdetails?appids=${g.appid}&filters=basic`, { fresh: true });
          (r?.[g.appid]?.data?.dlc || []).forEach((id) => dlcAppids.add(id));
        } catch {}
        await wait(250);
      }
      let owned = new Set();
      try {
        const o = await window.gjallar.fetchJson(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${settings.steamKey}&steamid=${settings.steamId}&include_appinfo=0&include_played_free_games=1`, { fresh: true });
        owned = new Set((o?.response?.games || []).map((g) => String(g.appid)));
      } catch { return; } // can't verify ownership this run - better to skip than risk flagging owned DLC as a deal
      const checkIds = [...dlcAppids].filter((id) => !owned.has(String(id))).slice(0, 20);
      const found = [];
      for (const id of checkIds) {
        try {
          const r = await window.gjallar.fetchJson(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=price_overview,basic&cc=${cc}`, { fresh: true });
          const d = r?.[id]?.data;
          if (d?.price_overview?.discount_percent > 0) found.push({ appid: id, name: d.name, discount: d.price_overview.discount_percent, price: d.price_overview.final_formatted, url: `https://store.steampowered.com/app/${id}` });
        } catch {}
        await wait(250);
      }
      try { await saveSettings({ dlcDeals: found.slice(0, 10), dlcCheckedAt: Date.now() }); } catch {}
      if (found.length) toast({ kind: 'ok', title: 'DLC on sale', body: found.slice(0, 3).map((d) => d.name).join(' · '), ms: 8000 });
    })();
  }, [settings, library.games, saveSettings, toast]);

  const openGame = useCallback((g) => setDetail(g), []);

  // Couch mode: sidebar button or hold both stick clicks (L3+R3) on a controller.
  const [couch, setCouch] = useState(false);
  const openCouch = useCallback(() => setCouch(true), []);
  usePadCombo(openCouch);
  useEffect(() => { window.__gjCouch = openCouch; }, [openCouch]);
  const navTo = (p) => (p === 'couch' ? setCouch(true) : setPage(p));

  useEffect(() => { window.gjallar.onOpenCouch(openCouch); }, [openCouch]);
  // As a session's shell (--couch-session) couch mode is all there is: leaving it is the session's own exit.
  const [session, setSession] = useState(null);
  useEffect(() => { window.gjallar.sessionInfo?.().then(setSession).catch(() => {}); }, []);
  const [roulette, setRoulette] = useState(false);
  // Command palette: Ctrl+K from anywhere in the app.
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  useEffect(() => {
    const typing = (e) => ['INPUT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable;
    const k = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); return; }
      if (e.key === '?' && !typing(e)) { e.preventDefault(); setShortcuts((s) => !s); return; }
      if (e.key === 'Escape') setShortcuts(false);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);
  // Theme realm on <html data-realm>.
  useEffect(() => { applyFonts(settings); }, [settings?.uiFont, settings?.headFont, settings?.uiScale, settings?.accent, settings?.uiBlur, settings?.bgMode]);
  useEffect(() => { document.documentElement.dataset.realm = settings?.realm || 'asgard'; }, [settings?.realm]);
  const [report, setReport] = useState(null);

  // Game session events (boost, playtime, auto save backup, session report).
  // Steam chat: show incoming messages / requests as toasts (Windows notifications cover the unfocused case).
  useEffect(() => window.gjallar.chat.onEvent((ev) => {
    if (ev.type === 'message' && !ev.echo && document.hasFocus()) toast({ kind: 'info', title: ev.name, body: ev.join ? 'Sent you a game invite' : ev.text.slice(0, 140), ms: 6000 });
    if (ev.type === 'invite' && document.hasFocus()) toast({ kind: 'info', title: 'Steam friend request', body: `${ev.friend?.name || 'Someone'} wants to be your friend`, ms: 8000 });
  }), [toast]);
  useEffect(() => window.gjallar.onSession((ev) => {
    if (ev.state === 'ended' && ev.reportId && ev.minutes >= 1) {
      window.gjallar.sessionReports().then((all) => setReport(all.find((r) => r.id === ev.reportId) || null)).catch(() => {});
    }
    if (ev.state === 'running') toast({ kind: 'ok', title: `${ev.name} is running`, body: ev.actions?.length ? `Game Boost: ${ev.actions.join(' · ')}` : 'Tracking playtime.' });
    if (ev.state === 'ended') {
      const b = ev.backup ? (ev.backup.error ? ` · save backup failed: ${ev.backup.error}` : ' · saves backed up') : '';
      toast({ kind: ev.backup?.error ? 'bad' : 'ok', title: `Welcome back from ${ev.name}`, body: `${ev.minutes} min played${b}`, ms: 8000 });
      refreshLibrary();
    }
  }), [toast, refreshLibrary]);
  useEffect(() => { window.__gjNav = (p) => { setDetail(null); setPage(p); }; window.__gjOpen = openGame; }, [openGame]);
  const goSearch = (q) => { setQuery(q); setPage('store'); };
  const hiddenKeys = new Set(settings?.hiddenGames || []);
  const visLib = hiddenKeys.size ? { ...library, games: library.games.filter((g) => !hiddenKeys.has(g.key)) } : library; // hidden games stay out of Home, couch mode and search
  const ctx = { openGame, settings, saveSettings, library: visLib, refreshLibrary, setPage, goSearch, openRoulette: () => setRoulette(true), openReport: setReport };

  const pages = {
    home: <Home {...ctx} />,
    store: <StorePage {...ctx} query={query} setQuery={setQuery} />,
    library: <Library {...ctx} library={library} />,
    storage: <Storage {...ctx} />,
    bundles: <Suspense fallback={null}><Bundles /></Suspense>,
    emulators: <Emulators {...ctx} />,
    retro: <Retro {...ctx} />,
    controllers: <Controllers {...ctx} />,
    friends: <FriendsPage />,
    achievements: <AchievementsPage />,
    workshop: <WorkshopPage library={library} />,
    reports: <ReportsPage />,
    downloads: <DownloadsPage />,
    screenshots: <ShotsPage />,
    wishlist: <Wishlist {...ctx} />,
    settings: <SettingsPage {...ctx} />,
  };

  return (
    <div className={settings?.reduceMotion ? 'reduce-motion' : ''} style={{ height: '100%' }}>
      {(settings?.bgMode || 'aurora') === 'aurora' && <Sky reduceMotion={settings?.reduceMotion} />}
      <ThemeBackground settings={settings} />
      <div className="shell">
        <TitleBar onSearch={goSearch} />
        <Sidebar page={page} setPage={navTo} counts={{ library: visLib.games.length || null, wishlist: settings?.wishlist?.length || null }} />
        <main className="main">
          <AnimatePresence mode="wait">
            <motion.div key={page + region} className="page" {...pageAnim}>
              <Suspense fallback={null}>{region ? pages[page] : null}</Suspense>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <Suspense fallback={null}>
      <AnimatePresence>{detail && <GameDetail key="detail" game={detail} onClose={() => setDetail(null)} {...ctx} />}</AnimatePresence>
      <CommandPalette open={palette} onClose={() => setPalette(false)} games={visLib.games} onNavigate={navTo} onOpenStore={(g) => { setPalette(false); openGame(g); }} onSearchStore={goSearch} />
      <AnimatePresence>{roulette && <Roulette key="roulette" library={library} onClose={() => setRoulette(false)} />}</AnimatePresence>
      <AnimatePresence>{report && <SessionReport key="report" report={report} onClose={() => setReport(null)} />}</AnimatePresence>
      <ChatInvites />
      <ShortcutSheet open={shortcuts} onClose={() => setShortcuts(false)} />
      <WeeklyDigest />
      <AnimatePresence>{settings && !settings.onboarded && !couch && <Welcome key="welcome" settings={settings} saveSettings={saveSettings} onDone={() => setSettings((s) => ({ ...s, onboarded: true }))} />}</AnimatePresence>
      {introOn && introStyle !== 'none' && (!settings || settings.onboarded !== false) && (introStyle === 'cinematic' ? <CouchSplash key="intro" /> : <Splash key="intro" style={introStyle} onDone={() => setIntroOn(false)} />)}
      <DesktopLaunch library={library} />
      <AnimatePresence>{couch && <CouchMode key="couch" library={visLib} settings={settings} saveSettings={saveSettings} onClose={() => { if (!session?.couchSession) setCouch(false); }} session={session} toast={toast} />}</AnimatePresence></Suspense>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Inner />
    </ToastProvider>
  );
}
