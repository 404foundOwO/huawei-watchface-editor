#!/bin/bash
# Huawei Theme Studio, run with Steam's Proton 8.0 (10.0 and 11.0 crashed on start).
# Program files are in prefix/, its Proton 8.0 settings are in proton8/. Log: run.log
C="$HOME/.local/share/Steam/steamapps/common"
BASE="$HOME/Apps/theme-studio"
export STEAM_COMPAT_DATA_PATH="$BASE/proton8"
export STEAM_COMPAT_CLIENT_INSTALL_PATH="$HOME/.local/share/Steam"
export SteamAppId=0 SteamGameId=0

# Closing the window can leave Theme Studio running hidden, which blocks a new window.
RUNNING='ThemeStudio\.exe'
if pgrep -f "$RUNNING" >/dev/null; then
  if i3-msg -t get_tree | grep -qE '"title":"Theme ?Studio"'; then
    i3-msg '[class="steam_app_0" title="Theme ?Studio"] focus' >/dev/null
    exit 0
  fi
  WINEPREFIX="$BASE/proton8/pfx" "$C/Proton 8.0/dist/bin/wineserver" -k 2>/dev/null
  pkill -f "$RUNNING"; sleep 3; pkill -9 -f "$RUNNING"; sleep 1
fi
exec "$C/SteamLinuxRuntime_sniper/run" -- "$C/Proton 8.0/proton" run \
  "$BASE/prefix/drive_c/users/steamuser/AppData/Local/Programs/ThemeStudio/ThemeStudio.exe" \
  --no-sandbox "$@" > "$BASE/run.log" 2>&1
