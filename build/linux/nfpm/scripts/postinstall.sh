#!/bin/sh
set -eu

# Refresh desktop entry database so menu launchers pick up new or updated metadata.
if command -v update-desktop-database >/dev/null 2>&1; then
  echo "Updating desktop database..."
  update-desktop-database -q /usr/share/applications || true
else
  echo "Warning: update-desktop-database command not found. Desktop file may not be immediately recognized." >&2
fi

# Refresh hicolor icon theme cache so updated app icons appear immediately on installs and upgrades.
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  echo "Updating hicolor icon cache..."
  gtk-update-icon-cache -f -t -q /usr/share/icons/hicolor || true
elif command -v gtk4-update-icon-cache >/dev/null 2>&1; then
  echo "Updating hicolor icon cache..."
  gtk4-update-icon-cache -f -t -q /usr/share/icons/hicolor || true
else
  echo "Warning: gtk-update-icon-cache command not found. Application icon may not be immediately updated." >&2
fi

# Refresh MIME database if available.
if command -v update-mime-database >/dev/null 2>&1; then
  echo "Updating MIME database..."
  update-mime-database -n /usr/share/mime || true
else
  echo "Warning: update-mime-database command not found. Custom URL schemes may not be immediately recognized." >&2
fi

exit 0
