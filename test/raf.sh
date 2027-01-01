#!/usr/bin/env bash
# raf.sh [GENxYÜK] [senaryo.js] : senaryo verilmezse üçü (raf.js, raf-yeni.js, raf-ara.js) ayrı laboratuvarlarda aynı anda çalışır
# ekran görüntüsü rafı, sahte ev klasöründe; Dosyalar'a ve bir GTK 4 penceresine gerçek sürükleme
# Her çalışmada yeni, boş bir geçici klasör açılır; yolu çıktının ilk satırındadır.
set -u; cd "$(dirname "$0")"; here=$PWD; olcu=${1:-1920x1080}
if [ -z "${2:-}" ]; then
  n=86; for t in raf.js raf-yeni.js raf-ara.js; do DAMLA_DISPLAY=$n ./raf.sh $olcu $t & isler="${isler:-} $!"; n=$((n+1)); done
  son=0; for i in $isler; do wait $i || son=1; done; exit $son
fi
export DAMLA_REAL=$HOME DAMLA_DISPLAY=${DAMLA_DISPLAY:-86}; DAMLA_LAB=$(mktemp -d "${TMPDIR:-/tmp}/damla-raf.XXXX") || exit 1
export DAMLA_LAB DAMLA_HOME=$DAMLA_LAB/home; echo "klasör: $2 $DAMLA_LAB"
shots=$DAMLA_HOME/Pictures/Screenshots; desk=$DAMLA_HOME/Desktop; mkdir -p "$desk" "$DAMLA_HOME/Hedef" "$shots"; : > "$DAMLA_LAB/app.log"; trap './lab.sh stop' EXIT
sizes=(1600x900 2560x1440 600x900 120x40 1200x300 1920x1080 800x600 1000x1000)
if [ "$2" = raf-ara.js ]; then /usr/bin/python3 metin.py "$shots" "$desk"; else
for i in 1 2 3 4 5 6 7 8; do
  f="$shots/Screenshot from 2026-12-0$i.png"
  ffmpeg -v error -y -f lavfi -i "testsrc2=size=${sizes[$((i-1))]}:rate=1,hue=h=$((i*45))" -frames:v 1 "$f"; touch -d "-$((i*50)) minutes" "$f"
done
ornek="$shots/Screenshot from 2026-12-07.png"
cp "$ornek" "$desk/Screenshot from masaustu.png"; touch -d "-3 days" "$desk/Screenshot from masaustu.png"
cp "$ornek" "$DAMLA_HOME/Pictures/tatil.png"; cp "$ornek" "$desk/tatil2.png"; echo bozuk > "$shots/bozuk.png"; echo x > "$shots/not.txt"
fi
./lab.sh start $olcu >/dev/null; ./lab.sh app nautilus --new-window "$DAMLA_HOME/Hedef"; ./lab.sh app /usr/bin/python3 "$here/windows.py" org.gnome.Terminal 1; sleep 3
./lab.sh eval "global.EV='$DAMLA_HOME'; 1" >/dev/null
./run.sh "$2" | tee "$DAMLA_LAB/sonuc.txt"
{
  if [ "$2" = raf.js ]; then
  f="$(ls "$DAMLA_HOME/Hedef")"
  if [ "$f" ]; then echo "GEÇTİ Dosyalar'a kopyalandı: $f"; else echo "KALDI Dosyalar'a ulaşmadı"; fi
  fi
  if [ "$2" = raf-ara.js ]; then stat -c 'yazı dosyası izni %a' "$DAMLA_LAB/cache/damla/metin.json"; elif grep -a DOSYA "$DAMLA_LAB/app.log"; then echo "GEÇTİ GTK 4 penceresine ulaştı"; else echo "KALDI GTK 4 penceresine ulaşmadı"; fi
  echo "CRITICAL: $(grep -ac 'St-CRITICAL\|Gjs-CRITICAL\|Clutter-CRITICAL\|GLib-GObject-CRITICAL' "$DAMLA_LAB/shell.log")"
} | tee -a "$DAMLA_LAB/sonuc.txt"
! grep -q KALDI "$DAMLA_LAB/sonuc.txt" && grep -q BİTTİ "$DAMLA_LAB/sonuc.txt"
