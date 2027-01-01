#!/usr/bin/env bash
# klasor.sh [senaryolar...] : sürüklerken klasörlerin içine girme; gerçek masaüstü simgeleri ve Dosyalar, sahte ev klasöründe
#   senaryo: ic (iç içe, taşı) ctrl (kopyala) dock (Dosyalar simgesi, pencere varken) dockbos (pencere yokken) uzun (kaydırma, iptal)
#             ayni (aynı adlı dosya) raf (raftaki ekran görüntüsünü klasöre)
set -u; cd "$(dirname "$0")"; here=$PWD; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-klasor.XXXX") || exit 1; n=100; real=$HOME; son=0; VS=${*:-ic ctrl dock dockbos uzun ayni raf}; echo "klasör: $B"
for v in $VS; do n=$((n+1)); (
  for try in 1 2 3; do
    d=$B/$v-$try; export DAMLA_LAB=$d DAMLA_DISPLAY=$n DAMLA_HOME=$d/home DAMLA_EXT="'ding@lab'" DAMLA_REAL=$real; H=$DAMLA_HOME
    mkdir -p "$H"/Desktop/{Projeler/{Web/{Taslak,Yayın},Mobil,.gizli},Boş,Uzun} "$H"/Belgeler/Raporlar/2027 "$H"/Pictures $d/config/gtk-3.0; for i in $(seq 30); do mkdir "$H/Desktop/Uzun/Klasör $i"; done
    chmod 555 "$H/Desktop/Projeler/Mobil"; echo bir > "$H/Desktop/bir.txt"; echo iki > "$H/Desktop/iki.txt"; echo dosya > "$H/Desktop/Projeler/not.txt"
    [ $v = ayni ] && echo eski > "$H/Desktop/Projeler/bir.txt"; [ $v = raf ] && { mkdir "$H/Pictures/Screenshots"; ffmpeg -v error -f lavfi -i testsrc2=size=900x600 -frames:v 1 "$H/Pictures/Screenshots/bir-goruntu.png"; }
    echo "file://$H/Belgeler Belgelerim" > $d/config/gtk-3.0/bookmarks; echo "sftp://sunucu/yer Uzak" >> $d/config/gtk-3.0/bookmarks
    ./lab.sh start 1920x1080 >/dev/null 2>&1; [ $v = dock ] && ./lab.sh app nautilus --new-window "$H/Belgeler"; sleep 4
    ./lab.sh eval 'global.get_window_actors().map(a=>a.meta_window.get_title()).join()' | grep -q "Desktop Icons" && break; ./lab.sh stop
  done
  ./lab.sh eval "global.V='$v'; global.EV='$H'; 1" >/dev/null; timeout 90 ./run.sh klasor.js > $B/$v.txt 2>&1
  (cd "$H"; find . -name "bir*.*" -o -name "iki*.txt" | LC_ALL=C sort | tr '\n' ' ') > $B/$v.dosya; s="$(cat $B/$v.dosya)"; echo "dosyalar: $s" >> $B/$v.txt
  case $v in ic) bek="./Desktop/Projeler/Web/Taslak/bir.txt ./Desktop/iki.txt ";; ctrl) bek="./Desktop/Projeler/Web/bir.txt ./Desktop/bir.txt ./Desktop/iki.txt ";; dock) bek="./Belgeler/Raporlar/bir.txt ./Desktop/iki.txt ";; dockbos) bek="./Belgeler/bir.txt ./Desktop/iki.txt ";; uzun) bek="./Desktop/Uzun/Klasör 30/iki.txt ./Desktop/bir.txt ";; ayni) bek="./Desktop/Projeler/bir.txt ./Desktop/bir.txt ./Desktop/iki.txt ";; raf) bek="./Desktop/Projeler/Web/bir-goruntu.png ./Desktop/bir.txt ./Desktop/iki.txt ./Pictures/Screenshots/bir-goruntu.png ";; esac
  [ "$s" = "$bek" ] && echo "GEÇTİ dosya doğru yerde" >> $B/$v.txt || echo "KALDI dosya yeri, beklenen: $bek" >> $B/$v.txt
  echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL' $d/shell.log) $(grep -a 'JS ERROR' -A3 $d/shell.log | grep -av DING | head -4)" >> $B/$v.txt; echo $d > $B/$v.lab
  grep -q BİTTİ $B/$v.txt || echo "KALDI senaryo bitmedi" >> $B/$v.txt; ./lab.sh stop ) & done; wait
for v in $VS; do echo "== $v"; grep -aE "GEÇTİ|KALDI|dosyalar:|CRITICAL|not:" $B/$v.txt | cut -c1-400; grep -q KALDI $B/$v.txt && son=1; done; exit $son
