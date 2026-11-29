# Linux / Arch

Gjallarhorn was built Windows-first; this is a from-scratch port of the Electron main process to Linux, written and
reviewed without access to a real Linux machine. It targets **Arch, specifically Hyprland/Wayland** (the common
"Omarchy"-style setup) - some pieces (window placement, the in-game overlay hotkey) are Hyprland-specific and won't
work the same way on other compositors or on X11.

## Building

```sh
npm ci
npm run package:linux   # produces release/Gjallarhorn-<version>.pacman and a .AppImage
```

Or build and install from source as a package:

```sh
makepkg -si   # uses the PKGBUILD at the repo root
```

## What should just work

- Steam library scanning, launching, store/price comparison, achievements, Steam chat, Workshop - all of this reads
  Steam's own cross-platform data files (VDF/ACF) or talks to Steam's web APIs, which don't care what OS wrote them.
- Epic via [Heroic Games Launcher](https://heroicgameslauncher.com/)/`legendary`, GOG via Heroic or a native GOG
  Linux installer under `~/GOG Games`, and anything [Lutris](https://lutris.net/) manages (Ubisoft Connect,
  Battle.net, EA, Riot, generic Wine prefixes).
- Couch mode's own on-screen controller navigation (it's the browser Gamepad API, which Electron supports
  identically on Linux).
- Hardware info, volume (PipeWire/`wpctl`), brightness, battery, WiFi, power actions (`systemctl`).
- Emulator detection (PATH binaries, Flatpak) - **not** the one-click GitHub-release installer Windows gets; Arch
  users are expected to install via pacman/AUR instead (Gjallarhorn copies the right command to your clipboard).

## What's best-effort / likely needs fixing once actually run

- **The in-game overlay hotkey and couch-mode-from-anywhere combo** read raw `/dev/input/eventN` devices directly.
  Button codes are the kernel's own normalized ones (should be fine across controllers), but analog stick scaling
  assumes the common Xbox-style `-32768..32767` range without querying each device's real range - sticks may read
  oddly on non-Xbox-compatible pads. This needs a controller plugged in to actually verify.
- **Window placement/focus** (launching a game on a specific monitor, "Resume game" bringing it back to front) goes
  through `hyprctl`. The exact JSON field names/dispatch syntax are from documented Hyprland conventions, not a live
  test - this is the single most likely thing to need a real fix.
- **Save backup/restore** only resolves the Proton-prefix path for Steam games (`compatdata/<appid>/pfx/...`) - a
  Lutris- or Heroic-managed game's Wine prefix lives somewhere else and isn't searched.
- **Do Not Disturb** tries `makoctl` then `dunstctl` - whichever notification daemon you're actually running.

## No Linux equivalent (disabled, not ported)

- **OptiScaler** proxies a Windows DLL a game loads directly; there's nothing to proxy under Proton, which has its
  own separate upscaler-override tools (DXVK_NVAPI, vkBasalt) that work completely differently.
- **Clip recording** is Xbox Game Bar specific.
- **CPU core-pinning "no throttle" tweak** uses `renice`/`taskset` as the closest available levers, but there's no
  real equivalent to Windows' EcoQoS/ProcessPowerThrottling API, and "fullscreen optimizations" has no Wayland
  concept to disable in the first place.
