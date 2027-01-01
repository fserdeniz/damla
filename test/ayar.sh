#!/usr/bin/env bash
# ayar.sh [sayfa raf aralik onde kucuk] : Damla ayarları sayfası ve her ayarın etkisi, sahte ev klasöründe
set -u; cd "$(dirname "$0")"; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-ayar.XXXX") || exit 1; n=170; son=0; VS=${*:-sayfa raf aralik onde kucuk}; echo "klasör: $B"
for v in $VS; do n=$((n+1)); (
  export DAMLA_LAB=$B/$v DAMLA_DISPLAY=$n DAMLA_REAL=$HOME DAMLA_HOME=$B/$v/home DAMLA_EXT="'tiling-assistant@ubuntu.com'"; mkdir -p $DAMLA_HOME/{Desktop,Pictures/Screenshots}
  /usr/bin/python3 metin.py "$DAMLA_HOME/Pictures/Screenshots" "$DAMLA_HOME/Desktop" >/dev/null 2>&1; find $DAMLA_HOME/Pictures/Screenshots -type f | sort | head -1 | { read -r f; [ "$f" ] && mv "$f" $DAMLA_LAB/bir.png; }
  find $DAMLA_HOME/Pictures/Screenshots $DAMLA_HOME/Desktop -type f -delete; [ -f $DAMLA_LAB/bir.png ] && mv $DAMLA_LAB/bir.png $DAMLA_HOME/Pictures/Screenshots/bir.png || ffmpeg -v error -f lavfi -i testsrc2=size=900x600 -frames:v 1 $DAMLA_HOME/Pictures/Screenshots/bir.png
  olcu=2560x1440; [ $v = kucuk ] && olcu=1280x720; ./lab.sh start $olcu >/dev/null 2>&1; ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Nautilus 4
  for i in $(seq 60); do ./lab.sh eval 'global.get_window_actors().filter(a => a.metaWindow.get_window_type() === 0 && a.metaWindow.get_wm_class()).length' | grep -q "'4'" && break; sleep .25; done; sleep 1.5
  ./lab.sh eval "global.V='$v'; global.EV='$DAMLA_HOME'; 1" >/dev/null; timeout 150 ./run.sh ayar.js > $B/$v.txt 2>&1; ./lab.sh stop
) & done; wait
for v in $VS; do echo "== $v"; cat $B/$v.txt; echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL\|GLib-GObject-CRITICAL\|GLib-GIO-CRITICAL\|mutter-CRITICAL' $B/$v/shell.log)"; grep -q KALDI $B/$v.txt && son=1; grep -q BİTTİ $B/$v.txt || { echo "KALDI bitmedi"; son=1; }; done; exit $son
