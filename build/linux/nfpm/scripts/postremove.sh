#!/bin/sh
set -eu

# Upgrade-aware postremove script for .deb (dpkg) and .rpm (rpm) packages.
# User configuration (~/.config/RequestMonkey) and local workspaces are never touched.
#
# Package manager argument conventions:
# - dpkg passes "upgrade", "failed-upgrade", or "abort-upgrade" on upgrades,
#   and "remove", "purge", or "disappear" on removal.
# - rpm passes the remaining installed package count as $1:
#   >= 1 during an in-place upgrade, 0 on final removal.
case "${1:-}" in
  upgrade|failed-upgrade|abort-upgrade)
    exit 0
    ;;
  ""|*[!0-9]*)
    # Non-numeric removal actions (e.g. dpkg "remove"/"purge", Arch post_remove): continue cleanup.
    ;;
  0)
    # RPM final removal ($1 == 0): continue cleanup.
    ;;
  *)
    # RPM upgrade ($1 >= 1): skip removal-only cleanup; postinstall handles cache refreshes.
    exit 0
    ;;
esac

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t -q /usr/share/icons/hicolor || true
elif command -v gtk4-update-icon-cache >/dev/null 2>&1; then
  gtk4-update-icon-cache -f -t -q /usr/share/icons/hicolor || true
fi

if command -v update-mime-database >/dev/null 2>&1; then
  update-mime-database -n /usr/share/mime || true
fi

exit 0
