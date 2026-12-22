// Window control on Linux, behind one small interface so the rest of the app doesn't care which Wayland compositor
// is running. Generic X11 tools (wmctrl/xdotool) don't reach Wayland clients, and Wayland has no standard way for an
// app to find, move or focus another app's window, so each compositor's own IPC is used:
//   Hyprland (Omarchy)  hyprctl
//   Niri (SaintOS)      niri msg
// Anywhere else every call returns empty/false, so window placement and focus-follow quietly do nothing.
//
// Normalized shapes:
//   window   { id, pid, title, appId, monitor }      monitor = output name (e.g. "eDP-1")
//   monitor  { name, x, y, width, height }            logical layout coordinates
const { execFileSync } = require('child_process');

function json(cmd, args) {
  try { return JSON.parse(execFileSync(cmd, args, { encoding: 'utf8', timeout: 5000 })); } catch { return null; }
}
function run(cmd, args) {
  try { execFileSync(cmd, args, { timeout: 5000, stdio: 'ignore' }); return true; } catch { return false; }
}

const hyprland = {
  monitors() {
    return (json('hyprctl', ['-j', 'monitors']) || []).map((m) => ({ name: m.name, id: m.id, x: m.x, y: m.y, width: m.width, height: m.height }));
  },
  windows() {
    // hyprctl's `monitor` field has been a numeric id in some versions and a name in others - accept either.
    const mons = hyprland.monitors();
    const nameOf = (v) => (mons.find((m) => String(m.id) === String(v) || m.name === String(v)) || {}).name || String(v);
    return (json('hyprctl', ['-j', 'clients']) || []).map((c) => ({ id: c.address, pid: c.pid, title: c.title || '', appId: c.class || '', monitor: nameOf(c.monitor) }));
  },
  // Hyprland's `pid:<pid>` selector matches the window's owning process exactly.
  focus: (w) => run('hyprctl', ['dispatch', 'focuswindow', `pid:${w.pid}`]), // also switches to its workspace
  close: (w) => run('hyprctl', ['dispatch', 'closewindow', `pid:${w.pid}`]),
  moveToMonitor: (w, mon) => run('hyprctl', ['dispatch', 'movewindow', `mon:${mon.name}`, `pid:${w.pid}`]),
};

const niri = {
  monitors() {
    const outs = json('niri', ['msg', '--json', 'outputs']) || {};
    return Object.values(outs).filter((o) => o && o.logical)
      .map((o) => ({ name: o.name, x: o.logical.x, y: o.logical.y, width: o.logical.width, height: o.logical.height }));
  },
  windows() {
    // Niri windows know their workspace; workspaces know their output.
    const wsOutput = new Map((json('niri', ['msg', '--json', 'workspaces']) || []).map((w) => [w.id, w.output]));
    return (json('niri', ['msg', '--json', 'windows']) || []).map((w) => ({
      id: w.id, pid: w.pid, title: w.title || '', appId: w.app_id || '', monitor: wsOutput.get(w.workspace_id) || null,
    }));
  },
  focus: (w) => run('niri', ['msg', 'action', 'focus-window', '--id', String(w.id)]), // also switches to its workspace
  close: (w) => run('niri', ['msg', 'action', 'close-window', '--id', String(w.id)]),
  moveToMonitor: (w, mon) => run('niri', ['msg', 'action', 'move-window-to-monitor', '--id', String(w.id), mon.name]),
};

const none = { monitors: () => [], windows: () => [], focus: () => false, close: () => false, moveToMonitor: () => false };

function backend() {
  if (process.platform !== 'linux') return none;
  if (process.env.NIRI_SOCKET) return niri;
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) return hyprland;
  return none;
}
function name() {
  const b = backend();
  return b === niri ? 'niri' : b === hyprland ? 'hyprland' : null;
}

// The windows that belong to any of these processes. A launcher that forks the real game into a child process
// needs every candidate pid tried.
function windowsForPids(pids) {
  const set = new Set(pids);
  return backend().windows().filter((w) => set.has(w.pid));
}
// The monitor containing the centre of a { x, y, w, h } rectangle (the launch target), else the first one.
function monitorFor(target) {
  const mons = backend().monitors();
  const cx = target.x + target.w / 2, cy = target.y + target.h / 2;
  return mons.find((m) => cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height) || mons[0] || null;
}

module.exports = {
  name,
  windows: () => backend().windows(),
  monitors: () => backend().monitors(),
  focus: (w) => backend().focus(w),
  close: (w) => backend().close(w),
  moveToMonitor: (w, mon) => backend().moveToMonitor(w, mon),
  windowsForPids,
  monitorFor,
};
