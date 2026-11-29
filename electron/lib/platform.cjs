// Small cross-platform helpers shared by every lib file that branches on OS. Nothing here is Windows- or Linux-specific
// itself - it just answers "which OS" and "where do things live" so the rest of the code can ask once, not re-detect.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const isWin = process.platform === 'win32';
const isLinux = process.platform === 'linux';
const isMac = process.platform === 'darwin';

// Is `bin` on $PATH? (POSIX `command -v`, since `which` itself isn't always installed).
function which(bin) {
  if (isWin) return null; // not used on Windows - kept platform-gated so callers don't need their own isWin checks
  try { return execFileSync('command', ['-v', bin], { shell: '/bin/sh', encoding: 'utf8' }).trim() || null; }
  catch { return null; }
}

// First existing path from a list of candidates, or null.
function firstExisting(paths) {
  return paths.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

// A Flatpak app's data directory (XDG_DATA_HOME equivalent inside the sandbox), e.g. for Steam: com.valvesoftware.Steam.
function flatpakDataDir(appId) {
  return path.join(os.homedir(), '.var', 'app', appId, '.local', 'share');
}

module.exports = { isWin, isLinux, isMac, which, firstExisting, flatpakDataDir, home: os.homedir };
