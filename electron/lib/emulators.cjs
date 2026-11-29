// One-click emulator installer. Downloads the latest official Windows x64 build of each emulator
// from its own release page into Gjallarhorn's managed folder:
//   dev / git checkout:  <repo>/emulators/<id>/        (gitignored)
//   packaged app:        %APPDATA%\Gjallarhorn\emulators\<id>\
// Nothing is redistributed by this repo; users download straight from each project.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { app, clipboard } = require('electron');
const net = require('./net.cjs');
const { isLinux, which, home } = require('./platform.cjs');

// Linux: "download the Windows GitHub release zip" doesn't translate - Arch users expect pacman/AUR, and Gjallarhorn
// should never silently invoke sudo. Detection instead checks for an already-installed PATH binary or Flatpak, and
// "install" hands back the right pacman/AUR command (copied to the clipboard) rather than running one itself.
// AUR package names confirmed against the real AUR RPC API (aur.archlinux.org) and official-repo names confirmed
// against a real pacman sync on Arch itself - not guessed. They can still be renamed/abandoned over time, same as
// any AUR package. Two were wrong on the first pass and corrected after checking: Eden's real package is `eden`
// (not `eden-emu-bin`), and PCSX2 has no `-bin` variant on AUR, only `pcsx2-git` (it's not in the official repos).
const LINUX_PKGS = {
  eden: { aur: 'eden', bin: 'eden' },
  rpcs3: { aur: 'rpcs3-git', bin: 'rpcs3' },
  shadps4: { aur: 'shadps4-git', bin: 'shadps4' },
  pcsx2: { aur: 'pcsx2-git', bin: 'pcsx2-qt', flatpak: 'net.pcsx2.PCSX2' },
  duckstation: { aur: 'duckstation-git', bin: 'duckstation-qt', flatpak: 'org.duckstation.DuckStation' },
  ppsspp: { pkg: 'ppsspp', bin: 'PPSSPPSDL' }, // in Arch's official [extra] repo; confirmed via `pacman -Fl ppsspp` - it ships PPSSPPSDL, not the Qt build the Windows naming convention suggested
  cemu: { aur: 'cemu-bin', bin: 'cemu', flatpak: 'info.cemu.Cemu' }, // confirmed via the AUR PKGBUILD's install line - lowercase, not `Cemu` like the Windows exe
  xemu: { aur: 'xemu-bin', bin: 'xemu', flatpak: 'app.xemu.xemu' },
  vita3k: { aur: 'vita3k-git', bin: 'vita3k' }, // confirmed via the AUR PKGBUILD's install line - lowercase, not `Vita3K`
  melonds: { aur: 'melonds-git', bin: 'melonDS', flatpak: 'net.kuribo64.melonDS' },
  azahar: { aur: 'azahar-git', bin: 'azahar', flatpak: 'org.azahar_emu.Azahar' },
  flycast: { aur: 'flycast-git', bin: 'flycast', flatpak: 'org.flycast.Flycast' },
  retroarch: { pkg: 'retroarch', bin: 'retroarch' }, // in [extra]
  dolphin: { pkg: 'dolphin-emu', bin: 'dolphin-emu' }, // in [extra]; Windows build has no auto-installer either, Arch's is simpler
  // xenia-canary: no Linux build exists at all (not a Gjallarhorn limitation - the project itself is Windows-only).
};
function flatpakInstalled(appId) {
  try { return fs.existsSync(path.join(home(), '.local', 'share', 'flatpak', 'app', appId)) || fs.existsSync(path.join('/var/lib/flatpak/app', appId)); } catch { return false; }
}
function installedLinux(id) {
  const spec = LINUX_PKGS[id];
  if (!spec) return null;
  const bin = spec.bin && which(spec.bin);
  if (bin) return { id, version: null, exe: bin, installedAt: null, via: 'system' };
  if (spec.flatpak && flatpakInstalled(spec.flatpak)) return { id, version: null, exe: `flatpak run ${spec.flatpak}`, installedAt: null, via: 'flatpak' };
  return null;
}
// Returns the command to hand the user rather than running it - copied to the clipboard, never executed with sudo here.
function installLinux(id) {
  const spec = LINUX_PKGS[id];
  if (!spec) throw new Error('This emulator has no known Arch package');
  const cmd = spec.pkg ? `sudo pacman -S ${spec.pkg}` : `yay -S ${spec.aur}`; // AUR needs a helper; [extra]/[community] packages don't
  clipboard.writeText(cmd);
  throw new Error(`Copied to clipboard: ${cmd} - run it in a terminal (Gjallarhorn won't run sudo for you)`);
}

// Install specs live in the main process so the renderer can't make us download arbitrary URLs.
const SPECS = {
  eden: { source: 'forgejo', repo: 'eden-emu/eden', asset: /^Eden-Windows-.*-amd64-clang-pgo\.zip$/i, exe: /^eden\.exe$/i },
  rpcs3: { source: 'github', repo: 'RPCS3/rpcs3-binaries-win', asset: /_win64.*\.7z$/i, exe: /^rpcs3\.exe$/i },
  shadps4: { source: 'github', repo: 'shadps4-emu/shadPS4', asset: /win64.*\.zip$/i, exe: /^shadps4\.exe$/i },
  pcsx2: { source: 'github', repo: 'PCSX2/pcsx2', asset: /windows-x64-Qt\.7z$/i, exe: /^pcsx2-qt\.exe$/i },
  duckstation: { source: 'github', repo: 'stenzek/duckstation', asset: /^duckstation-windows-x64-release\.zip$/i, exe: /^duckstation-qt.*\.exe$/i },
  ppsspp: { source: 'github', repo: 'hrydgard/ppsspp', asset: /Windows-x64\.zip$/i, exe: /^PPSSPPWindows64\.exe$/i },
  cemu: { source: 'github', repo: 'cemu-project/Cemu', asset: /windows-x64\.zip$/i, exe: /^Cemu\.exe$/i },
  xemu: { source: 'github', repo: 'xemu-project/xemu', asset: /^xemu-[\d.]+-windows-x86_64\.zip$/i, exe: /^xemu\.exe$/i },
  'xenia-canary': { source: 'github', repo: 'xenia-canary/xenia-canary-releases', asset: /windows.*\.zip$/i, exe: /^xenia_canary\.exe$/i },
  vita3k: { source: 'github', repo: 'Vita3K/Vita3K', asset: /^windows-latest\.zip$/i, exe: /^Vita3K\.exe$/i },
  melonds: { source: 'github', repo: 'melonDS-emu/melonDS', asset: /windows-x86_64\.zip$/i, exe: /^melonDS\.exe$/i },
  azahar: { source: 'github', repo: 'azahar-emu/azahar', asset: /^azahar-windows-msvc-[\d.]+\.zip$/i, exe: /^azahar\.exe$/i },
  flycast: { source: 'github', repo: 'flyinghead/flycast', asset: /win64.*\.zip$/i, exe: /^flycast\.exe$/i },
  retroarch: { source: 'retroarch', repo: 'libretro/RetroArch', exe: /^retroarch\.exe$/i },
  // dolphin: no GitHub release binaries; the UI links to dolphin-emu.org instead.
};

function managedRoot() {
  return app.isPackaged ? path.join(app.getPath('userData'), 'emulators') : path.join(app.getAppPath(), 'emulators');
}

function findExe(dir, re, depth = 0) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  const hit = ents.find((e) => e.isFile() && re.test(e.name));
  if (hit) return path.join(dir, hit.name);
  if (depth > 3) return null;
  for (const e of ents) {
    if (e.isDirectory() && e.name !== '_download') {
      const r = findExe(path.join(dir, e.name), re, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

function installed(id) {
  if (isLinux) return installedLinux(id);
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(managedRoot(), id, 'gjallarhorn.json'), 'utf8'));
    if (meta.exe && fs.existsSync(meta.exe)) return meta;
  } catch {}
  return null;
}

async function resolveLatest(id) {
  const spec = SPECS[id];
  if (!spec) throw new Error('This emulator has no automatic installer');
  if (spec.source === 'github' || spec.source === 'retroarch') {
    const r = await net.get(`https://api.github.com/repos/${spec.repo}/releases/latest`);
    if (spec.source === 'retroarch') {
      const ver = r.tag_name.replace(/^v/, '');
      return { version: ver, name: 'RetroArch.7z', notes: (r.body || '').slice(0, 3000), page: r.html_url, url: `https://buildbot.libretro.com/stable/${ver}/windows/x86_64/RetroArch.7z` };
    }
    const a = r.assets.find((x) => spec.asset.test(x.name));
    if (!a) throw new Error(`No Windows build found in ${spec.repo} ${r.tag_name}`);
    return { version: r.tag_name, notes: (r.body || '').slice(0, 3000), page: r.html_url, name: a.name, url: a.browser_download_url, size: a.size };
  }
  if (spec.source === 'forgejo') {
    const list = await net.get(`https://git.eden-emu.dev/api/v1/repos/${spec.repo}/releases?limit=5`);
    for (const r of list) {
      if (r.prerelease || r.draft) continue;
      const a = (r.assets || []).find((x) => spec.asset.test(x.name));
      if (a) return { version: r.tag_name, notes: (r.body || '').slice(0, 3000), page: r.html_url, name: a.name, url: a.browser_download_url, size: a.size };
    }
    throw new Error('No Windows build found for Eden');
  }
  throw new Error('Unknown source');
}

function sevenZip() {
  for (const p of ['C:\\Program Files\\7-Zip\\7z.exe', 'C:\\Program Files (x86)\\7-Zip\\7z.exe']) if (fs.existsSync(p)) return p;
  return null;
}

function extract(archive, dest) {
  const z = sevenZip();
  if (z) execFileSync(z, ['x', '-y', `-o${dest}`, archive], { stdio: 'ignore' });
  else execFileSync('tar', ['-xf', archive, '-C', dest], { stdio: 'ignore' }); // Windows bsdtar reads zip + 7z
}

const busy = new Set();

async function install(id, onProgress = () => {}) {
  if (isLinux) return installLinux(id); // throws - see installLinux's comment
  if (busy.has(id)) throw new Error('Already installing');
  busy.add(id);
  try {
    const spec = SPECS[id];
    const rel = await resolveLatest(id);
    const dir = path.join(managedRoot(), id);
    const dl = path.join(dir, '_download');
    fs.mkdirSync(dl, { recursive: true });
    const archive = path.join(dl, rel.name);
    onProgress({ id, phase: 'download', p: 0 });
    await net.download(rel.url, archive, (p) => onProgress({ id, phase: 'download', p }));
    onProgress({ id, phase: 'extract', p: 1 });
    extract(archive, dir);
    fs.rmSync(dl, { recursive: true, force: true });
    const exe = findExe(dir, spec.exe);
    if (!exe) throw new Error('Installed, but could not find the emulator executable');
    // Portable mode where supported, so settings stay next to the emulator.
    if (id === 'pcsx2' || id === 'duckstation') fs.writeFileSync(path.join(path.dirname(exe), 'portable.txt'), '');
    const meta = { id, version: rel.version, exe, installedAt: Date.now() };
    fs.writeFileSync(path.join(dir, 'gjallarhorn.json'), JSON.stringify(meta, null, 2));
    onProgress({ id, phase: 'done', p: 1 });
    return meta;
  } finally {
    busy.delete(id);
  }
}

function uninstall(id) {
  if (isLinux) {
    const spec = LINUX_PKGS[id];
    if (!spec?.pkg && !spec?.aur) throw new Error('This emulator has no known Arch package');
    clipboard.writeText(`sudo pacman -R ${spec.pkg || spec.aur}`);
    throw new Error(`Copied to clipboard: sudo pacman -R ${spec.pkg || spec.aur} - run it in a terminal`);
  }
  const dir = path.join(managedRoot(), id);
  if (!dir.startsWith(managedRoot()) || !fs.existsSync(dir)) return true;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

// Updates for emulators Gjallarhorn installed itself. On Linux these are pacman/AUR-managed (or Flatpak's own update
// flow), so the system package manager already owns update notifications - nothing to check here.
async function checkUpdates() {
  if (isLinux) return [];
  const out = [];
  for (const id of Object.keys(SPECS)) {
    const cur = installed(id);
    if (!cur) continue;
    try {
      const rel = await resolveLatest(id);
      if (rel.version && rel.version !== cur.version) out.push({ id, current: cur.version, latest: rel.version, notes: rel.notes || '', url: rel.page || null });
    } catch {}
  }
  return out;
}

module.exports = { checkUpdates, install, uninstall, installed, resolveLatest, managedRoot, hasInstaller: (id) => (isLinux ? !!LINUX_PKGS[id] : !!SPECS[id]) };
