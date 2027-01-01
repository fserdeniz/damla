#!/usr/bin/env bash
# gercek.sh [seçenekler...] : gerçek masaüstü simgeleri ve Dosyalar ile sürükleme, sahte ev klasöründe
#   seçenek: tire ile birleşik -> dogrudan oynat yukari klasor ctrl hizli kartta ikonda bar (kipirtisiz: fareyi oynatmadan)
cd "$(dirname "$0")"; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-gercek.XXXX"); n=90; real=$HOME; son=0
VS=${*:-kipirtisiz kipirtisiz-ctrl oynat-ctrl kartta}
for v in $VS; do n=$((n+1)); (
  for try in 1 2 3; do
    d=$B/$v-$try; export DAMLA_LAB=$d DAMLA_DISPLAY=$n DAMLA_HOME=$d/home DAMLA_EXT="'ding@lab'" DAMLA_REAL=$real
    mkdir -p $DAMLA_HOME/{Desktop,Belgeler,Indirilenler} $d/config; echo bir > $DAMLA_HOME/Desktop/bir.txt; echo iki > $DAMLA_HOME/Desktop/iki.txt
    for i in $(seq 12); do mkdir $DAMLA_HOME/Belgeler/klasor$i; echo x > $DAMLA_HOME/Belgeler/dosya$i.md; done
    ./lab.sh start 2560x1440 >/dev/null 2>&1; ./lab.sh app nautilus --new-window $DAMLA_HOME/Belgeler; sleep 2; ./lab.sh app nautilus --new-window $DAMLA_HOME/Indirilenler; sleep 2.5
    ./lab.sh eval 'global.get_window_actors().map(a=>a.meta_window.get_title()).join()' | grep -q "Desktop Icons.*Belgeler.*Indirilenler" && break; ./lab.sh stop
  done
  ./lab.sh eval "global.V='$v'; global.SRC=[64,190]; global.SRC2=[64,310]; 1" >/dev/null
  timeout 60 ./run.sh gercek.js > $B/$v.txt 2>&1; f=$(cd $DAMLA_HOME; find Belgeler -name '*.txt')
  case $v in kartta*|ikonda*|*bar*) [ "$f" ] && echo "KALDI beklenmeyen kopya";; *) [ "$f" ] && echo "GEÇTİ dosya ulaştı: $f" || echo "KALDI dosya ulaşmadı";; esac >> $B/$v.txt
  grep -q BİTTİ $B/$v.txt || echo "KALDI senaryo bitmedi" >> $B/$v.txt; ./lab.sh stop ) & done; wait
for v in $VS; do echo "== $v"; grep -E "^(GEÇTİ|KALDI|BİLİNEN)|yanıt" $B/$v.txt | cut -c1-200; grep -q KALDI $B/$v.txt && son=1; done; exit $son
