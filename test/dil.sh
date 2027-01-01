#!/usr/bin/env bash
# dil.sh : sözlük denetimi, İngilizce arayüz ve dilin çalışırken değişmesi, sahte ev klasöründe
set -u; cd "$(dirname "$0")"; son=0; gjs -m dil.js || son=1; LC_ALL=tr_TR.UTF-8 gjs -m dil.js >/dev/null || { echo "KALDI Türkçe sistemde sözlük denetimi"; son=1; }
DAMLA_LAB=$(mktemp -d "${TMPDIR:-/tmp}/damla-dil.XXXX") || exit 1
export DAMLA_LAB DAMLA_DISPLAY=${DAMLA_DISPLAY:-190} DAMLA_REAL=$HOME DAMLA_HOME=$DAMLA_LAB/home DAMLA_DIL=auto; mkdir -p $DAMLA_HOME/{Desktop,Pictures/Screenshots}; echo "klasör: $DAMLA_LAB"; trap './lab.sh stop' EXIT
/usr/bin/python3 metin.py "$DAMLA_HOME/Pictures/Screenshots" "$DAMLA_HOME/Desktop" >/dev/null 2>&1
LANG=en_US.UTF-8 LANGUAGE= LC_ALL= ./lab.sh start 1920x1080 >/dev/null 2>&1; ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Nautilus 4; sleep 4
timeout 150 ./run.sh dil-ekran.js | tee $DAMLA_LAB/sonuc.txt
echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL\|GLib-GObject-CRITICAL\|GLib-GIO-CRITICAL\|mutter-CRITICAL' $DAMLA_LAB/shell.log)"
! grep -q KALDI $DAMLA_LAB/sonuc.txt && grep -q BİTTİ $DAMLA_LAB/sonuc.txt && exit $son; exit 1
