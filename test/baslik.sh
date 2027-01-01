#!/usr/bin/env bash
# baslik.sh [dugme birlik ubuntu kod] : pencereyi başlığındaki düğmelerin üstünden sürükleme
#   dugme, birlik: başlığı düğme dolu deneme uygulaması (baslik.py)   ubuntu: Dosyalar, Terminal, Metin Düzenleyici
#   kod: gerçek VS Code, boş profille (kuruluysa)
# DAMLA_YASLA: Ubuntu'nunki yerine sınanacak kenara yaslama eklentisi (tiling-assistant@leleat-on-github)
set -u; cd "$(dirname "$0")"; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-baslik.XXXX") || exit 1; n=${DAMLA_YASLA:+10}; n=$((220 + ${n:-0})); Y=${DAMLA_YASLA:-tiling-assistant@ubuntu.com}; son=0; VS=${*:-dugme birlik ubuntu kod}; echo "klasör: $B"
command -v code >/dev/null || VS=${VS//kod/}
for v in $VS; do n=$((n+1)); (
  export DAMLA_LAB=$B/$v DAMLA_DISPLAY=$n DAMLA_REAL=$HOME DAMLA_HOME=$B/$v/home DAMLA_EXT="'$Y'"; X=$DAMLA_LAB/data/gnome-shell/extensions; mkdir -p $DAMLA_HOME/proje $DAMLA_LAB/data/applications $X; [ "${DAMLA_YASLA:-}" ] && ln -sfn $DAMLA_REAL/.local/share/gnome-shell/extensions/$Y $X/$Y; : > $DAMLA_LAB/app.log
  for a in Bir Iki Gezgin Yavas; do printf '[Desktop Entry]\nType=Application\nName=%s\nIcon=text-editor\nExec=/usr/bin/python3 %s/baslik.py damla.%s\nCategories=%s\n' $a "$PWD" $a "$([ $a = Gezgin ] && echo 'Network;WebBrowser;' || echo 'Utility;')" > $DAMLA_LAB/data/applications/damla.$a.desktop; done
  ./lab.sh start 1920x1080 >/dev/null 2>&1
  if [ $v = kod ]; then ./lab.sh app code --password-store=basic --user-data-dir $DAMLA_LAB/vs --extensions-dir $DAMLA_LAB/vx --disable-workspace-trust --skip-welcome --skip-release-notes -n $DAMLA_HOME/proje; sleep 12
  elif [ $v = ubuntu ]; then echo merhaba > $DAMLA_HOME/not.txt; ./lab.sh app nautilus --new-window $DAMLA_HOME/proje; ./lab.sh app gnome-terminal; ./lab.sh app gnome-text-editor $DAMLA_HOME/not.txt; sleep 6
  else for a in Bir Iki Gezgin Yavas; do ./lab.sh app /usr/bin/python3 $PWD/baslik.py damla.$a; done; sleep 4; fi
  ./lab.sh eval "global.V='$v'; global.YASLA='$Y'; global.GUNLUK='$DAMLA_LAB/app.log'; 1" >/dev/null; timeout 110 ./run.sh baslik.js > $B/$v.txt 2>&1; ./lab.sh stop
) & done; wait
for v in $VS; do echo "== $v"; cat $B/$v.txt; echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL\|GLib-GObject-CRITICAL\|mutter-CRITICAL' $B/$v/shell.log)"; grep -q KALDI $B/$v.txt && son=1; grep -q BİTTİ $B/$v.txt || { echo "KALDI bitmedi"; son=1; }; done; exit $son
