#!/usr/bin/env bash
# birlik.sh [senaryolar...] : pencereleri camla birleştirme. birles boyut birlikte ayril uyg (gerçek uygulamalar) dosya
#   düzenler: duz-hepsi duz-grup duz-ustuste duz-uyg
set -u; cd "$(dirname "$0")"; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-birlik.XXXX") || exit 1; n=110; son=0; VS=${*:-birles boyut birlikte ayril uyg dosya duz-hepsi duz-grup duz-ustuste duz-uyg}; echo "klasör: $B"
for v in $VS; do n=$((n+1)); while [ $(jobs -rp | wc -l) -ge 5 ]; do wait -n; done; (
  export DAMLA_LAB=$B/$v DAMLA_DISPLAY=$n DAMLA_EXT="'tiling-assistant@ubuntu.com'"; mkdir -p $DAMLA_LAB
  js=birlik.js say=3; case $v in duz-*) js=duzen.js say=4;; esac; [[ $v = *uyg ]] && say=3
  case $v in *uyg) export DAMLA_REAL=$HOME DAMLA_HOME=$DAMLA_LAB/home; mkdir -p $DAMLA_HOME/Belgeler/{Bir,İki};; esac
  ./lab.sh start 2560x1440 >/dev/null 2>&1
  if [[ $v = *uyg ]]; then
    ./lab.sh app nautilus --new-window $DAMLA_HOME/Belgeler; ./lab.sh app gnome-terminal -- cat; ./lab.sh app /usr/bin/python3 $PWD/duz.py
  else
    ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Nautilus $say; [ $v = dosya ] && ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Terminal 1
  fi
  [ $v = dosya ] && bek=4 || bek=$say   # beklenen pencere sayısı
  for i in $(seq 60); do ./lab.sh eval 'global.get_window_actors().filter(a => a.metaWindow.get_window_type() === 0 && a.metaWindow.get_wm_class()).length' | grep -q "'$bek'" && break; sleep .25; done; sleep 1.5
  ./lab.sh eval "global.V='$v'; 1" >/dev/null; timeout 100 ./run.sh $js > $B/$v.txt 2>&1; ./lab.sh stop
) & done; wait
for v in $VS; do echo "== $v"; cat $B/$v.txt; echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL\|GLib-GObject-CRITICAL\|mutter-CRITICAL\|libmutter-CRITICAL' $B/$v/shell.log)"; grep -q KALDI $B/$v.txt && son=1; grep -q BİTTİ $B/$v.txt || { echo "KALDI bitmedi"; son=1; }; done; exit $son
