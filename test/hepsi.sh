#!/usr/bin/env bash
# hepsi.sh : her senaryoyu kendi temiz laboratuvarında, aynı anda çalıştırır
cd "$(dirname "$0")"; base=${DAMLA_LAB:-${TMPDIR:-/tmp}/damla-lab-$UID}; n=80
for t in drag drag-max hover; do
  n=$((n + 1)); (
    export DAMLA_LAB=$base-$t DAMLA_DISPLAY=$n; mkdir -p $DAMLA_LAB
    ./lab.sh start >/dev/null; : > $DAMLA_LAB/app.log
    ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Nautilus 3
    ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Terminal 1; sleep 3
    ./run.sh $t.js > $DAMLA_LAB/sonuc.txt 2>&1; ./lab.sh stop
  ) & done; wait
for t in drag drag-max hover; do echo "== $t"; cat $base-$t/sonuc.txt; grep -a DROP $base-$t/app.log; done
! grep -q KALDI $base-{drag,drag-max,hover}/sonuc.txt
