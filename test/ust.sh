#!/usr/bin/env bash
# ust.sh [GENxYÜK] : üst bar damlaları (SENARYO="ust.js durum.js wifi.js sayfa.js" ile seçilir), sahte oynatıcı ve sahte ses kartıyla
cd "$(dirname "$0")"; export DAMLA_LAB=${DAMLA_LAB:-${TMPDIR:-/tmp}/damla-lab-$UID}-ust DAMLA_DISPLAY=${DAMLA_DISPLAY:-85}; mkdir -p $DAMLA_LAB; : > $DAMLA_LAB/app.log
bitir() { for p in $(pgrep -f "oynatici.py|^pipewire"); do tr '\0' '\n' < /proc/$p/environ 2>/dev/null | grep -qx "XDG_RUNTIME_DIR=$DAMLA_LAB/run" && kill $p; done; ./lab.sh stop; }
bitir; trap bitir EXIT
python3 -c "
import gi; gi.require_version('GdkPixbuf','2.0')
from gi.repository import GdkPixbuf
p=GdkPixbuf.Pixbuf.new(0,False,8,120,120); p.fill(0xd8702aff); p.savev('$DAMLA_LAB/kapak.png','png',[],[])"
./ses.sh; sleep .5; ./lab.sh start $1 >/dev/null
./lab.sh app /usr/bin/python3 $PWD/oynatici.py $DAMLA_LAB/kapak.png; ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Nautilus 3; sleep 2.5
for t in ${SENARYO:-ust.js durum.js wifi.js sayfa.js}; do ./run.sh $t; done | tee $DAMLA_LAB/sonuc.txt; echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL\|GLib-GObject-CRITICAL' $DAMLA_LAB/shell.log)"; grep -a MPRIS $DAMLA_LAB/app.log | tr "\n" " "
! grep -q KALDI $DAMLA_LAB/sonuc.txt && grep -q BİTTİ $DAMLA_LAB/sonuc.txt
