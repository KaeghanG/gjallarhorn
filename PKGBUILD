# Maintainer: Gjallarhorn contributors
# Builds from the project's own source via its existing electron-builder config (package.json "package:linux"
# script), rather than wrapping electron-builder's own .pacman output a second time - package() just lays out
# electron-builder's unpacked app (release/linux-unpacked) the normal /usr/lib/<pkg> + /usr/bin symlink way and
# writes its own .desktop entry, so there's no dependency on exactly what metadata electron-builder's pacman
# target happens to embed.
#
# Verified with a real `makepkg -s` run on real Arch (a WSL2 archlinux install). Caught and fixed three real bugs
# this way: an unescaped apostrophe in "Arch's" below broke bash's quoting and made makepkg try to write straight to
# /usr instead of $pkgdir; package.json was missing the `homepage` field electron-builder's pacman/fpm target
# requires; and electron-builder's bundled fpm binary needs `libxcrypt-compat` (legacy libcrypt.so.1) that a fresh
# Arch install doesn't have by default - none of these would show up from reading the file, only from running it.
pkgname=gjallarhorn-git
pkgver=0.1.0.r0.0000000
pkgrel=1
pkgdesc="Norse-themed game hub: Steam/Epic/GOG/Lutris library, price comparison, couch mode, emulators"
arch=('x86_64')
url="https://github.com/KaeghanG/gjallarhorn"
license=('MIT')
depends=('gtk3' 'nss' 'libnotify' 'libxss' 'alsa-lib')
makedepends=('git' 'nodejs' 'npm' 'libxcrypt-compat')
optdepends=(
  'steam: Steam library scanning and launching'
  'heroic-games-launcher-bin: Epic and GOG library support (legendary/gogdl)'
  'lutris: Ubisoft Connect, Battle.net, EA, and Riot game detection'
  'hyprland: window placement and focus-follow for launched games'
  'niri: window placement and focus-follow for launched games (Hyprland or Niri)'
  'wpctl: volume control (part of pipewire, the default audio stack on Arch)'
  'networkmanager: wifi status in couch mode and the system panel'
  'power-profiles-daemon: battery/power info'
)
provides=('gjallarhorn')
conflicts=('gjallarhorn')
source=("$pkgname::git+$url.git")
sha256sums=('SKIP')

pkgver() {
  cd "$pkgname"
  printf "0.1.0.r%s.%s" "$(git rev-list --count HEAD)" "$(git rev-parse --short HEAD)"
}

build() {
  cd "$pkgname"
  npm ci
  npm run package:linux
}

package() {
  cd "$pkgname"
  local appdir="$pkgdir/usr/lib/gjallarhorn"
  install -dm755 "$appdir"
  cp -r release/linux-unpacked/* "$appdir/"
  # electron-builder's unpacked output ships its own suid sandbox helper; it needs these exact permissions to work
  # (Electron refuses to start without a correctly-permissioned chrome-sandbox, same as any other Electron AUR package).
  if [ -f "$appdir/chrome-sandbox" ]; then
    chmod 4755 "$appdir/chrome-sandbox"
  fi

  install -dm755 "$pkgdir/usr/bin"
  ln -sf /usr/lib/gjallarhorn/gjallarhorn "$pkgdir/usr/bin/gjallarhorn"

  install -Dm644 build/icon.png "$pkgdir/usr/share/icons/hicolor/512x512/apps/gjallarhorn.png"

  install -dm755 "$pkgdir/usr/share/applications"
  cat > "$pkgdir/usr/share/applications/gjallarhorn.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Gjallarhorn
Comment=Norse-themed game hub
Exec=gjallarhorn %U
Icon=gjallarhorn
Categories=Game;
Terminal=false
StartupWMClass=Gjallarhorn
EOF

  install -Dm644 LICENSE "$pkgdir/usr/share/licenses/$pkgname/LICENSE" 2>/dev/null || true
}
