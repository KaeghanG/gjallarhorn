// Game sessions: after a launch, wait for the game's process, apply Game Boost, track playtime,
// and when it exits undo the boost and (optionally) back up saves.
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { app } = require('electron');
const { isLinux, which } = require('./platform.cjs');

const ptFile = () => path.join(app.getPath('userData'), 'playtime.json');
const loadPt = () => { try { return JSON.parse(fs.readFileSync(ptFile(), 'utf8')); } catch { return {}; } };
const savePt = (d) => fs.writeFileSync(ptFile(), JSON.stringify(d, null, 1));

// /proc/<pid>/comm truncates at 15 characters (a long-standing kernel limit) - cmdline's argv[0] doesn't, so it's the
// more reliable name source even though it costs one more read per process.
function procName(pid) {
  try { return path.basename(fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0] || '').toLowerCase() || null; } catch { return null; }
}
function processesLinux() {
  return new Promise((resolve) => {
    let pids = [];
    try { pids = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch { return resolve([]); }
    resolve(pids.map((p) => ({ pid: Number(p), name: procName(p) })).filter((p) => p.name));
  });
}
function processes() {
  if (isLinux) return processesLinux();
  return new Promise((resolve) => {
    execFile('tasklist', ['/fo', 'csv', '/nh'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve([]);
      resolve(out.split(/\r?\n/).map((l) => l.match(/^"([^"]+)","(\d+)"/)).filter(Boolean).map((m) => ({ name: m[1].toLowerCase(), pid: Number(m[2]) })));
    });
  });
}

const ps = (cmd) => new Promise((r) => execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true }, () => r()));

// Wallpaper Engine is a Windows-only app (no native Linux build or Proton-friendly headless mode) - nothing to pause.
function wallpaperExe(libraryDirs) {
  if (isLinux) return null;
  const cands = [...libraryDirs.map((d) => path.join(d, 'wallpaper64.exe')), 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\wallpaper_engine\\wallpaper64.exe'];
  return cands.find((p) => fs.existsSync(p)) || null;
}

// ---------- Hyprland window control (Omarchy's compositor) ----------
// Generic X11 tools (wmctrl/xdotool) don't reach Wayland clients; Hyprland's own IPC (hyprctl) is the only reliable
// way to find/move/focus a window here. None of this has a fallback for other Wayland compositors (each has its own,
// incompatible protocol for this - e.g. wlr-foreign-toplevel-management on wlroots-based ones) or for X11 sessions.
function hyprctlJson(args) {
  try { return JSON.parse(require('child_process').execFileSync('hyprctl', ['-j', ...args], { encoding: 'utf8', timeout: 5000 })); } catch { return null; }
}
function hyprctlDispatch(args) {
  try { require('child_process').execFileSync('hyprctl', ['dispatch', ...args], { timeout: 5000 }); return true; } catch { return false; }
}
// Hyprland's own `pid:<pid>` client selector only matches the window's OWNING process exactly, not children - so a
// launcher that forks the real game into a child pid needs every candidate pid tried, same as the Windows version
// tries every name-matched process for one with a window handle.
function hyprClientsForPids(pids) {
  const clients = hyprctlJson(['clients']) || [];
  const set = new Set(pids);
  return clients.filter((c) => set.has(c.pid));
}
function monitorFor(target) {
  const mons = hyprctlJson(['monitors']) || [];
  const cx = target.x + target.w / 2, cy = target.y + target.h / 2;
  return mons.find((m) => cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height) || mons[0] || null;
}

// ---- Debug log (so a launch/placement that misbehaves can be diagnosed): <userData>/launch-debug.log ----
function dbg(msg) {
  try {
    const f = path.join(app.getPath('userData'), 'launch-debug.log');
    let old = '';
    try { old = fs.readFileSync(f, 'utf8'); } catch {}
    if (old.length > 150000) old = old.slice(-80000);
    fs.writeFileSync(f, old + `[${new Date().toISOString()}] ${msg}\n`);
  } catch {}
}

// ---- Which processes belong to a game? By install FOLDER, not only by a guessed exe name (launchers, anti-cheat stubs, wrong guesses). ----
const HELPER = /(crash|report|helper|unins|easyanticheat|redist|dxsetup|webhelper|updater)/i;
function dirProcessesLinux(dir) {
  return new Promise((resolve) => {
    const d = dir.replace(/\/+$/, '') + '/';
    let pids = [];
    try { pids = fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x)); } catch { return resolve([]); }
    const out = [];
    for (const pid of pids) {
      let exe;
      try { exe = fs.readlinkSync(`/proc/${pid}/exe`); } catch { continue; } // another user's process, or it already exited
      if (exe.toLowerCase().startsWith(d.toLowerCase())) out.push({ pid: Number(pid), name: path.basename(exe).toLowerCase() });
    }
    resolve(out);
  });
}
function dirProcesses(dir) {
  if (!dir) return Promise.resolve([]);
  if (isLinux) return dirProcessesLinux(dir);
  return new Promise((resolve) => {
    const d = dir.replace(/[\\/]+$/, '') + '\\';
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      '$d = $env:GJ_DIR; Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { $_.Id.ToString() + "," + $_.ProcessName }'],
    { windowsHide: true, env: { ...process.env, GJ_DIR: d }, timeout: 20000 }, (err, out) => {
      if (err) return resolve([]);
      resolve(String(out).split(/\r?\n/).map((l) => l.trim().split(',')).filter((p) => p.length === 2 && p[0]).map((p) => ({ pid: Number(p[0]), name: p[1].toLowerCase() + '.exe' })));
    });
  });
}

// ---- Open the game on the monitor the user launched it from ----
// A PowerShell script (a file: here-strings don't survive -Command) finds every visible window of the game's processes (matched by install
// folder, or by exe name for emulators) and moves any that are on another monitor to the target monitor. Windows that fill their monitor
// (fullscreen / borderless) are resized to the target monitor; normal windows keep their size and are centered on it. It keeps watching until
// the window has stayed on the target for 75 s (Elden Ring, for one, jumps back to the main monitor ~45 s in, when its menu finishes loading)
// or the timeout passes; it gives up after 8 moves so it never fights a game. Splash windows
// (< 640x360) and minimized windows are ignored. Best effort: exclusive-fullscreen games that ignore window moves stay where they are.
// target = { x, y, w, h } in physical pixels (from Electron's screen.dipToScreenRect).
// NOTE: PowerShell variable names are case-insensitive: parameters are TX/TY/TW/TH so they can't collide with other variables.
const PLACE_PS1 = `param([string]$Name,[string]$Dir,[int]$TX,[int]$TY,[int]$TW,[int]$TH,[int]$Timeout=240)
Add-Type -TypeDefinition @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class GjW {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MI mi);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int size; public RECT mon; public RECT work; public uint flags; }
  public static List<IntPtr> WindowsOf(uint pid) {
    var list = new List<IntPtr>();
    EnumWindows(delegate (IntPtr h, IntPtr l) { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
}
"@
[GjW]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
try { [System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal' } catch {}   # never compete with the game for CPU
$deadline = (Get-Date).AddSeconds($Timeout)
$okSince = $null
$settled = $false
$moves = 0
while ((Get-Date) -lt $deadline) {
  # By exe name (works for anti-cheat-protected games, whose path Windows hides) AND by install folder (catches renamed/launched helpers).
  $procs = @()
  if ($Name -and $Name -ne 'none') { $procs += @(Get-Process -Name $Name -ErrorAction SilentlyContinue) }
  if ($Dir) { $procs += @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($Dir, [StringComparison]::OrdinalIgnoreCase) }) }
  $procs = @($procs | Sort-Object Id -Unique)
  $moved = $false; $seenOk = $false
  foreach ($pr in $procs) {
    foreach ($hwnd in [GjW]::WindowsOf([uint32]$pr.Id)) {
      $r = New-Object GjW+RECT
      [GjW]::GetWindowRect($hwnd, [ref]$r) | Out-Null
      $winW = $r.R - $r.L; $winH = $r.B - $r.T
      if ($winW -lt 640 -or $winH -lt 360 -or $r.L -le -30000) { continue }
      $cx = $r.L + [int]($winW / 2); $cy = $r.T + [int]($winH / 2)
      if ($cx -ge $TX -and $cx -lt ($TX + $TW) -and $cy -ge $TY -and $cy -lt ($TY + $TH)) { $seenOk = $true; continue }
      $mon = [GjW]::MonitorFromWindow($hwnd, 2)
      $mi = New-Object GjW+MI
      $mi.size = [Runtime.InteropServices.Marshal]::SizeOf($mi)
      [GjW]::GetMonitorInfo($mon, [ref]$mi) | Out-Null
      $monW = $mi.mon.R - $mi.mon.L; $monH = $mi.mon.B - $mi.mon.T
      if (($winW -ge $monW - 8) -and ($winH -ge $monH - 8)) { $nx = $TX; $ny = $TY; $nw = $TW; $nh = $TH }
      else { $nw = [Math]::Min($winW, $TW); $nh = [Math]::Min($winH, $TH); $nx = $TX + [int](($TW - $nw) / 2); $ny = $TY + [int](($TH - $nh) / 2) }
      $okMove = [GjW]::SetWindowPos($hwnd, [IntPtr]::Zero, $nx, $ny, $nw, $nh, 0x0204)
      $moved = $true; $moves++
      Write-Output ("MOVED " + $pr.ProcessName + " from " + $r.L + "," + $r.T + " " + $winW + "x" + $winH + " to " + $nx + "," + $ny + " " + $nw + "x" + $nh + " ok=" + $okMove)
    }
  }
  if ($moved) { $okSince = $null }
  elseif ($seenOk) {
    if ($null -eq $okSince) { $okSince = Get-Date }
    elseif (((Get-Date) - $okSince).TotalSeconds -gt 75) { $settled = $true; Write-Output 'SETTLED on target'; break }
  }
  if ($moves -gt 8) { Write-Output 'GAVE UP: the game keeps moving itself back'; break }
  Start-Sleep -Milliseconds 800
}
if (-not $settled) { Write-Output ('ENDED without settling; processes seen at the end: ' + $procs.Count) }
`;
// Move the game's window to the monitor it was launched from. Precision placement (the Windows script also resizes a
// windowed game to exactly fill its target monitor) matters far less here, since most games run under Hyprland as a
// fullscreen/gamescope-style surface already - this only handles "which monitor", not exact size/position.
function placeWindowLinux(exeName, target, timeoutSec = 120, dir = null) {
  if (!target || (!exeName && !dir)) return Promise.resolve('');
  const mon = monitorFor(target);
  if (!mon) return Promise.resolve('no monitor matched the launch target');
  const name = (exeName || '').toLowerCase();
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutSec * 1000;
    let settledSince = null, moves = 0;
    // hyprctl's exact `monitor` field shape (numeric id vs name) has varied across versions - accept either match.
    const onTargetMonitor = (c) => String(c.monitor) === String(mon.id) || String(c.monitor) === String(mon.name);
    const tick = async () => {
      if (Date.now() > deadline) return resolve('timed out without settling');
      const pidSet = new Set();
      if (name) (await processesLinux()).filter((p) => p.name === name).forEach((p) => pidSet.add(p.pid));
      if (dir) (await dirProcessesLinux(dir)).forEach((p) => pidSet.add(p.pid));
      if (!pidSet.size) return setTimeout(tick, 800);
      const clients = hyprClientsForPids([...pidSet]);
      if (!clients.length) return setTimeout(tick, 800);
      let movedAny = false;
      for (const c of clients) {
        if (onTargetMonitor(c)) continue;
        hyprctlDispatch(['movewindow', `mon:${mon.name}`, `pid:${c.pid}`]);
        movedAny = true; moves++;
      }
      if (movedAny) { settledSince = null; }
      else {
        settledSince ||= Date.now();
        if (Date.now() - settledSince > 2000) return resolve('settled on target');
      }
      if (moves > 8) return resolve('gave up: window keeps moving itself back');
      setTimeout(tick, 800);
    };
    tick();
  });
}
function placeWindow(exeName, target, timeoutSec = 120, dir = null) {
  if (isLinux) return placeWindowLinux(exeName, target, timeoutSec, dir);
  if (!target || (!exeName && !dir)) return Promise.resolve('');
  return new Promise((resolve) => {
    const file = path.join(app.getPath('userData'), 'place-window.ps1');
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, PLACE_PS1); } catch { return resolve(''); }
    const name = (exeName || '').replace(/\.exe$/i, '');
    const d = dir ? dir.replace(/[\\/]+$/, '') + '\\' : '';
    const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file,
      '-Name', name || 'none', '-Dir', d, '-TX', String(Math.round(target.x)), '-TY', String(Math.round(target.y)), '-TW', String(Math.round(target.w)), '-TH', String(Math.round(target.h)), '-Timeout', String(timeoutSec)],
    { windowsHide: true });
    let out = '';
    child.stdout.on('data', (x) => (out += x));
    child.stderr.on('data', (x) => (out += 'ERR ' + x));
    child.on('error', () => resolve(''));
    child.on('exit', () => resolve(out.trim()));
  });
}

// ---- GPU sampling for session reports (nvidia-smi; silently does nothing on non-NVIDIA PCs) ----
function startSampler() {
  const samples = [];
  let child = null;
  try {
    child = spawn('nvidia-smi', ['--query-gpu=temperature.gpu,utilization.gpu,power.draw,memory.used,clocks.gr', '--format=csv,noheader,nounits', '-l', '5'], { windowsHide: true });
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) {
        const [temp, util, power, vram, clock] = l.split(',').map((x) => Number(x.trim()));
        if (isFinite(temp)) samples.push({ t: Date.now(), temp, util, power: isFinite(power) ? power : null, vram, clock });
        if (samples.length > 20000) samples.shift();
      }
    });
    child.on('error', () => {});
  } catch {}
  return { stop: () => { try { child?.kill(); } catch {} return samples; } };
}

const repFile = () => path.join(app.getPath('userData'), 'session-reports.json');
const loadReports = () => { try { return JSON.parse(fs.readFileSync(repFile(), 'utf8')); } catch { return []; } };
function saveReport(game, start, samples) {
  const avg = (k) => (samples.length ? Math.round((samples.reduce((a, s) => a + (s[k] || 0), 0) / samples.length) * 10) / 10 : null);
  const max = (k) => (samples.length ? Math.max(...samples.map((s) => s[k] || 0)) : null);
  // Thin long sessions to ~600 points so the file stays small.
  const step = Math.max(1, Math.ceil(samples.length / 600));
  const r = {
    id: `${start}-${game.key}`, key: game.key, name: game.name, start, end: Date.now(), minutes: Math.round((Date.now() - start) / 60000),
    samples: samples.filter((_, i) => i % step === 0),
    summary: { avgTemp: avg('temp'), maxTemp: max('temp'), avgUtil: avg('util'), avgPower: avg('power'), maxVram: max('vram') },
  };
  // Cap per-game (so a game played only occasionally doesn't get pushed out by a game played daily) as well as overall.
  const merged = [r, ...loadReports()];
  const perGameCap = 50, totalCap = 1000, seen = new Map(), capped = [];
  for (const rep of merged) {
    const n = seen.get(rep.key) || 0;
    if (n >= perGameCap) continue;
    seen.set(rep.key, n + 1);
    capped.push(rep);
    if (capped.length >= totalCap) break;
  }
  fs.writeFileSync(repFile(), JSON.stringify(capped));
  return r.id;
}

let current = null;

function start(game, exe, opts, hooks) {
  // opts: { boostPriority, pauseWallpaper, autoBackup, wallpaperDir }
  if (current) current.cancel = true;
  // The game's install folder is the reliable way to recognise its processes; the exe guess alone often misses (launchers, EAC stubs).
  const dir = game.dir || (exe ? path.dirname(exe) : null);
  if (!exe && !dir) return null;
  const name = exe ? path.basename(exe).toLowerCase() : null;
  const s = { game, exe, name, names: new Set(), startedAt: null, pid: null, cancel: false, actions: [] };
  current = s;
  hooks.emit({ state: 'waiting', key: game.key, name: game.name });
  dbg(`launch "${game.name}": exe=${exe} dir=${dir} target=${JSON.stringify(opts.target || null)}`);

  const loop = async () => {
    const t0 = Date.now();
    const deadline = t0 + 4 * 60 * 1000; // games behind launchers can take a while
    while (!s.cancel && Date.now() < deadline) {
      let found = null;
      if (name) { const p = (await processes()).find((x) => x.name === name); if (p) found = { pid: p.pid, names: [name] }; }
      // Folder matching is a fallback: anti-cheat launcher stubs (start_protected_game.exe) show up in the folder first, but the real game
      // is the exe we expect, so give that 30 s to appear before settling for whatever else is running from the folder.
      if (!found && dir && (!name || Date.now() - t0 > 30000)) {
        const list = (await dirProcesses(dir)).filter((x) => !HELPER.test(x.name));
        if (list.length) found = { pid: list[0].pid, names: [...new Set(list.map((x) => x.name))] };
      }
      // Always watch for the expected exe too: protected games hide their path, so the folder check can never see them.
      if (found) { s.pid = found.pid; s.names = new Set(found.names); if (name) s.names.add(name); break; }
      await new Promise((r) => setTimeout(r, 3000));
    }
    if (s.cancel || !s.pid) { dbg(`"${game.name}": process not found (cancel=${s.cancel})`); hooks.emit({ state: 'gave-up', key: game.key, name: game.name }); if (current === s) current = null; return; }
    s.startedAt = Date.now();
    dbg(`"${game.name}": running as ${[...s.names].join(', ')} (pid ${s.pid})`);
    if (opts.target) placeWindow(name || '', opts.target, 240, dir).then((out) => dbg(`placement "${game.name}": ${out.split(/\r?\n/).slice(-6).join(' | ') || '(no output)'}`));

    // ---- Boost ----
    if (opts.boostPriority) {
      await ps(`try { (Get-Process -Id ${s.pid}).PriorityClass = 'High' } catch {}`);
      s.actions.push('High CPU priority');
    }
    if (opts.perf && (opts.perf.noThrottle || opts.perf.performanceCores)) {
      try { const acts = await require('./perf.cjs').tune(s.pid, opts.perf); acts.forEach((a) => s.actions.push(a)); dbg(`"${game.name}": tuning -> ${acts.join(' | ') || 'nothing applied'}`); } catch (e) { dbg(`tuning failed: ${e.message}`); }
    }
    const we = opts.pauseWallpaper ? wallpaperExe([opts.wallpaperDir].filter(Boolean)) : null;
    if (we && (await processes()).some((x) => x.name === 'wallpaper64.exe' || x.name === 'wallpaper32.exe')) {
      execFile(we, ['-control', 'pause'], { windowsHide: true }, () => {});
      s.weExe = we;
      s.actions.push('Wallpaper Engine paused');
    }
    hooks.emit({ state: 'running', key: game.key, name: game.name, actions: s.actions });
    const sampler = startSampler();

    // ---- Wait for exit ----
    while (!s.cancel) {
      await new Promise((r) => setTimeout(r, 5000));
      if ((await processes()).some((x) => s.names.has(x.name))) continue;
      // Known processes are gone: make sure nothing else from the game's folder is still running (launcher stubs hand off to the real exe).
      const more = dir ? (await dirProcesses(dir)).filter((x) => !HELPER.test(x.name)) : [];
      if (!more.length) break;
      more.forEach((x) => s.names.add(x.name));
    }
    dbg(`"${game.name}": ended after ${Math.round((Date.now() - s.startedAt) / 60000)} min`);
    const ms = Date.now() - s.startedAt;
    const reportId = saveReport(game, s.startedAt, sampler.stop());
    if (s.weExe) execFile(s.weExe, ['-control', 'play'], { windowsHide: true }, () => {});
    const pt = loadPt();
    const e = (pt[game.key] ||= { total: 0, sessions: 0 });
    e.total += ms; e.sessions += 1; e.last = Date.now(); e.name = game.name;
    savePt(pt);
    let backup = null;
    if (opts.autoBackup) {
      try { backup = await hooks.backup(game); } catch (err) { backup = { error: err.message }; }
    }
    hooks.emit({ state: 'ended', key: game.key, name: game.name, minutes: Math.round(ms / 60000), backup, reportId });
    if (current === s) current = null;
  };
  loop();
  return true;
}

// Close the game started from Gjallarhorn: politely first (like clicking the window's X), or forcefully.
// Bring the running game's window to the front (restore if minimised). Used by "Resume game" in the in-game menu.
const FOCUS_CS = `Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class GjFocus {
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte sc, uint fl, UIntPtr ex);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  public static void Go(IntPtr h) {
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); // a tapped Alt lifts Windows' foreground lock
    if (IsIconic(h)) ShowWindow(h, 9);
    BringWindowToTop(h); SetForegroundWindow(h);
  }
}
"@
`;
async function currentPidsLinux() {
  // The names set already carries whatever dirProcesses()/the initial name match found - re-querying the live
  // process list (rather than trusting current.pid alone) matches a launcher that forked the real game into a
  // different pid than the one session.cjs first noticed.
  const names = new Set([...current.names]);
  const all = await processesLinux();
  return all.filter((p) => names.has(p.name)).map((p) => p.pid);
}
function focusGame() {
  if (!current?.startedAt) return Promise.resolve(false);
  if (isLinux) {
    return currentPidsLinux().then((pids) => {
      const clients = hyprClientsForPids(pids);
      for (const c of clients) hyprctlDispatch(['focuswindow', `pid:${c.pid}`]); // Hyprland also switches to its workspace
      return clients.length > 0;
    });
  }
  const names = [...current.names].map((n) => n.replace(/\.exe$/i, '')).filter(Boolean);
  if (!names.length) return Promise.resolve(false);
  const list = names.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
  return ps(FOCUS_CS + `Get-Process -Name ${list} -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [GjFocus]::Go($_.MainWindowHandle) }`).then(() => true);
}

function closeCurrent(force = false) {
  if (!current?.startedAt) return Promise.resolve(false);
  if (isLinux) {
    dbg(`closing "${current.game.name}" (${force ? 'force' : 'graceful'})`);
    return currentPidsLinux().then((pids) => {
      if (!pids.length) return false;
      for (const pid of pids) { try { process.kill(pid, force ? 'SIGKILL' : 'SIGTERM'); } catch {} }
      if (!force) {
        // Graceful first, force if it ignored SIGTERM - same two-step as the Windows CloseMainWindow()-then-Stop-Process.
        setTimeout(() => { for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch {} } }, 6000);
      }
      return true;
    });
  }
  const names = [...current.names].map((n) => n.replace(/\.exe$/i, '')).filter(Boolean);
  if (!names.length) return Promise.resolve(false);
  dbg(`closing "${current.game.name}" (${force ? 'force' : 'graceful'}): ${names.join(', ')}`);
  const list = names.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
  const action = force ? 'Stop-Process -Id $_.Id -Force' : '$_.CloseMainWindow() | Out-Null';
  const finish = force ? '' : `; Start-Sleep 6; Get-Process -Name ${list} -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`; // graceful first, force if it ignored us
  ps(`Get-Process -Name ${list} -ErrorAction SilentlyContinue | ForEach-Object { ${action} }${finish}`);
  return Promise.resolve(true);
}

module.exports = { start, placeWindow, closeCurrent, focusGame, playtime: loadPt, reports: loadReports, processes, status: () => (current ? { key: current.game.key, name: current.game.name, running: !!current.startedAt, actions: current.actions } : null) };
