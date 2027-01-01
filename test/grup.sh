#!/usr/bin/env bash
# grup.sh [gercek arayuz zor] : pencere gruplarını kaydetme ve açma, sahte ev klasöründe
#   gercek: Dosyalar, Terminal ve Metin Düzenleyici kapatılıp geri açılır. Ötekiler windows.py'yi uygulama gibi gösterir.
set -u; cd "$(dirname "$0")"; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-grup.XXXX") || exit 1; n=${DAMLA_SADE:+10}; n=$((200 + ${n:-0})); son=0; VS=${*:-gercek arayuz zor}; echo "klasör: $B"
for v in $VS; do n=$((n+1)); (
  export DAMLA_LAB=$B/$v DAMLA_DISPLAY=$n DAMLA_REAL=$HOME DAMLA_HOME=$B/$v/home; H=$DAMLA_HOME; mkdir -p $H/{Desktop,Pictures,Belgeler,Projeler} $DAMLA_LAB/data/applications; echo merhaba > $H/Belgeler/not.txt
  for a in Bir Iki Tek; do printf '[Desktop Entry]\nType=Application\nName=%s\nIcon=text-editor\nExec=/usr/bin/python3 %s/windows.py damla.%s 1\n%b' $a "$PWD" $a "$([ $a = Tek ] && echo SingleMainWindow=true || echo "Actions=new-window;\n[Desktop Action new-window]\nName=Yeni pencere\nExec=/usr/bin/python3 $PWD/windows.py damla.$a 1")" > $DAMLA_LAB/data/applications/damla.$a.desktop; done
  # Açılan ama pencere göstermeyen uygulama
  printf '[Desktop Entry]\nType=Application\nName=Yok\nExec=/bin/true\n' > $DAMLA_LAB/data/applications/damla.Yok.desktop
  ./lab.sh start 1920x1080 >/dev/null 2>&1
  if [ $v = gercek ]; then ./lab.sh app nautilus --new-window $H/Belgeler; sleep 2; ./lab.sh app nautilus --new-window $H/Projeler; ./lab.sh app gnome-terminal; ./lab.sh app gnome-text-editor $H/Belgeler/not.txt
  else for a in Bir Iki Tek; do ./lab.sh app /usr/bin/python3 $PWD/windows.py damla.$a 1; done; fi; sleep 4
  ./lab.sh eval "global.V='$v'; global.EV='$H'; 1" >/dev/null; timeout 110 ./run.sh grup.js > $B/$v.txt 2>&1; ./lab.sh stop
) & done; wait
for v in $VS; do echo "== $v"; cat $B/$v.txt; echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL\|GLib-GObject-CRITICAL\|GLib-GIO-CRITICAL\|mutter-CRITICAL' $B/$v/shell.log)"; grep -q KALDI $B/$v.txt && son=1; grep -q BİTTİ $B/$v.txt || { echo "KALDI bitmedi"; son=1; }; done; exit $son
