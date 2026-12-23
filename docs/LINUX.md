# Linux / Arch

Gjallarhorn was built Windows-first; this is a from-scratch port of the Electron main process to Linux. It targets
**Arch, specifically Hyprland/Wayland** (the common "Omarchy"-style setup), and **Niri** (SaintOS ships Gjallarhorn
built in). Window control (placement, focus-follow, closing Steam's Big Picture) goes through each compositor's own
IPC in `electron/lib/wm.cjs`: `hyprctl` on Hyprland, `niri msg` on Niri. On other compositors and on X11 those
features quietly do nothing; the rest of the app works the same.

Where `saint-game` is installed (SaintOS), emulators and launcher-started games (GOG, Riot and other `launchExe`
games) are started through it, so they get the same GameMode, game-GPU, MangoHud and per-game profile treatment
as Steam games. Steam games themselves are still started by Steam (`-applaunch`); SaintOS's own Steam launch
option covers those. See `gameCommand()` in `electron/lib/platform.cjs`.

**Couch session.** `gjallarhorn --couch-session` runs Gjallarhorn as a login session's shell: straight into couch mode,
no way back to the desktop window, and its exit runs `GJALLARHORN_EXIT_COMMAND` (label: `GJALLARHORN_EXIT_LABEL`) or
quits. SaintOS's couch mode uses it (`saintctl session switch couch`): Niri with a couch config starts it, restarts it
if it closes, and sets the exit to "Switch to desktop".

Most of it has now been exercised against a real Linux kernel (WSL2, both Ubuntu and a real `archlinux` WSL
install) - real `/proc`, `/sys`, SQLite, and a virtual gamepad created via `uinput` to drive the evdev reader end to
end - which caught and fixed one real bug (the combo-hold callback was re-firing every tick instead of once) and
confirmed several things that were only reasoned about before: GNU tar genuinely cannot write zip format via `-a`
(unlike Windows' bsdtar), and a handful of guessed AUR/Arch package and binary names were wrong (fixed after checking
against the real AUR API and `pacman` - see `electron/lib/emulators.cjs`'s comments for specifics). The PKGBUILD
itself has now been run for real with `makepkg -si` on that Arch install - it built a real `.pkg.tar.zst`, installed
it with `pacman -U`, and the resulting `/usr/bin/gjallarhorn` is a valid binary that launches and runs Electron's own
startup code correctly (it stops there for the expected reason: no Wayland/X11 display exists in that sandbox). Three
real bugs only showed up once it was actually run, not from reading it: an unescaped apostrophe in "Arch's" broke the
whole file's bash quoting, `package.json` was missing the `homepage` field electron-builder's pacman/fpm target
requires, and electron-builder's bundled `fpm` needs `libxcrypt-compat` (legacy `libcrypt.so.1`), which a fresh Arch
install doesn't have by default. All fixed. What's **still** never been run is anything needing an actual Wayland
compositor - no sandbox this was tested in has one - so `hyprctl`-based window placement/focus is the biggest
remaining unknown. See the breakdown below.

## Building

```sh
npm ci
npm run package:linux   # produces release/Gjallarhorn-<version>.pacman and a .AppImage
```

Or build and install from source as a package - this path has been run for real end-to-end (build, package, install,
binary launch):

```sh
makepkg -si   # uses the PKGBUILD at the repo root
```

Steam needs Arch's `multilib` repository enabled (it's a 32-bit-capable package) - if `pacman -S steam` says the
package isn't found, enable `[multilib]` in `/etc/pacman.conf` and `pacman -Sy` first. This is normal, expected Arch
setup, not a Gjallarhorn-specific step.

## Verified against a real Linux kernel (WSL2), not just reviewed

- **Steam/Epic/GOG library scanning** - real VDF and legendary/Heroic JSON files, parsed and matched correctly.
- **Process detection** (`/proc`-based, used for session tracking and window placement) - confirmed it reads a
  process's full `cmdline` rather than the kernel's 15-character-truncated `comm`, the whole reason it's implemented
  that way.
- **Storage mount-point grouping** - resolves real `/proc/mounts` entries correctly.
- **Hardware info** - real `/proc/cpuinfo`/sysfs CPU data, real battery via `/sys/class/power_supply` (WSL2 happened
  to pass the host's real battery through, a nice bonus).
- **CPU tuning** (`perf.cjs`) - real sysfs `cpufreq` reads; "fullscreen optimizations" correctly refuses outright
  (no Wayland equivalent exists).
- **Lutris detection** - a real `sqlite3` query against a `pga.db`, correct filtering and `lutris:rungame/<slug>`
  launch link.
- **The in-game overlay hotkey and couch-mode-from-anywhere combo** (`padwatch.cjs`) - driven end to end with a
  virtual gamepad (`uinput`/`python3-evdev`): device discovery via `/proc/bus/input/devices`, button bit-mapping,
  analog stick scaling/inversion, and the Guide button all came back correct. **Found and fixed one real bug here**:
  the combo callback fired repeatedly for as long as the combo was held instead of once (a `-Infinity` sentinel that
  was supposed to mean "already fired" instead made the hold-duration check permanently true).
- **Save backup/restore** - a full backup-then-restore round trip, byte-for-byte. Also directly confirmed the thing
  the `.tar.gz`-instead-of-`.zip` fix was for: `tar -a -f out.zip` on real GNU tar does **not** produce valid zip
  output (checked the magic bytes), proving that would have silently produced broken backups.
- **The PKGBUILD itself** - a real `makepkg -si` on real Arch, not a dry read. Caught three bugs that only a real
  run could: a stray apostrophe breaking the whole file's bash quoting, a missing `homepage` field electron-builder's
  pacman target requires, and a missing `libxcrypt-compat` build dependency electron-builder's bundled `fpm` needs
  on a fresh Arch install. Fixed all three; it now builds, packages, and installs cleanly, and the installed
  `/usr/bin/gjallarhorn` is a valid binary that runs Electron's own startup code correctly before stopping for the
  one reason that's actually expected (no display in that sandbox).
- **Emulator/launcher package and binary names** (`electron/lib/emulators.cjs`) - checked against the real AUR RPC
  API and `pacman -Si`/`-Fl`, not guessed from naming conventions. Found and fixed four wrong ones: Eden's and
  PCSX2's AUR package names, and Cemu's/Vita3K's binary name casing.

## Still genuinely unverified - no Wayland compositor exists in any sandbox this was tested in

- **Window placement/focus** (launching a game on a specific monitor, "Resume game" bringing it back to front, the
  Guide-button Big-Picture-close) all go through `wm.cjs`. On Hyprland the exact JSON field names/dispatch syntax
  are from documented Hyprland conventions, never actually run against a live Hyprland session - this is the single
  most likely thing to need a real fix on the actual Omarchy box. On Niri the commands and fields were checked
  against Niri 26.04's own IPC definitions (`niri-ipc`); a live run is part of SaintOS's VM test.
- **Analog stick range** assumes the common Xbox-style `-32768..32767` range without querying each device's real
  `EVIOCGABS` range (not reachable without a native ioctl binding) - button/combo detection doesn't depend on this
  at all (verified above), but stick position display might be off on non-Xbox-compatible pads.
- **Volume/WiFi/DND** (`wpctl`/`nmcli`/`makoctl`/`dunstctl`) only got as far as confirming they don't crash when
  the relevant tool/hardware is absent - no PipeWire, NetworkManager, or notification daemon exists in the test
  sandbox to check the real values against.
- **Save backup/restore** only resolves the Proton-prefix path for Steam games (`compatdata/<appid>/pfx/...`) - a
  Lutris- or Heroic-managed game's Wine prefix lives somewhere else and isn't searched.

## No Linux equivalent (disabled, not ported)

- **OptiScaler** proxies a Windows DLL a game loads directly; there's nothing to proxy under Proton, which has its
  own separate upscaler-override tools (DXVK_NVAPI, vkBasalt) that work completely differently.
- **Clip recording** is Xbox Game Bar specific.
- **CPU core-pinning "no throttle" tweak** uses `renice`/`taskset` as the closest available levers, but there's no
  real equivalent to Windows' EcoQoS/ProcessPowerThrottling API, and "fullscreen optimizations" has no Wayland
  concept to disable in the first place.
