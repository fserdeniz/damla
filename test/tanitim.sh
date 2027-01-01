#!/usr/bin/env bash
# tanitim.sh : docs/ içindeki README görüntülerini temiz bir Ubuntu'da, sahte ev klasöründe yeniden üretir
set -u; cd "$(dirname "$0")"; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-tanitim.XXXX") || exit 1; n=180; echo "klasör: $B"; docs=$PWD/../docs
for v in resim en film; do n=$((n+1)); (
  export DAMLA_SADE=1 DAMLA_LAB=$B/$v DAMLA_DISPLAY=$n DAMLA_REAL=$HOME DAMLA_HOME=$B/$v/home; mkdir -p $DAMLA_HOME/{Desktop,Pictures/Screenshots}
  r=$v; [ $v = en ] && { export DAMLA_DIL=en LC_ALL=en_US.UTF-8; r=resim; }
  [ $r = resim ] && /usr/bin/python3 metin.py $DAMLA_HOME/Pictures/Screenshots $DAMLA_HOME/Desktop
  ./lab.sh start 1920x1080 >/dev/null 2>&1
  ./lab.sh eval 'const b = new imports.gi.Gio.Settings({schema_id: "org.gnome.desktop.background"}), u = "file:///usr/share/backgrounds/Northan_lights_by_mizuno.webp"; b.set_string("picture-uri", u); b.set_string("picture-uri-dark", u); const i = new imports.gi.Gio.Settings({schema_id: "org.gnome.desktop.interface"}); i.set_string("color-scheme", "prefer-dark"); i.set_string("gtk-theme", "Yaru-blue-dark"); i.set_string("icon-theme", "Yaru-blue"); const d = new imports.gi.Gio.Settings({schema_id: "org.gnome.shell.extensions.dash-to-dock"}); d.set_boolean("extend-height", false); d.set_boolean("dock-fixed", '$([ $r = resim ] && echo true || echo false)'); 1' >/dev/null
  if [ $r = resim ]; then ffmpeg -v error -y -f lavfi -i "gradients=s=240x240:c0=0xf06a3a:c1=0x7a2fd0:x0=0:y0=0:x1=240:y1=240" -frames:v 1 $DAMLA_LAB/kapak.png; ./lab.sh app /usr/bin/python3 $PWD/oynatici.py $DAMLA_LAB/kapak.png; fi
  ./lab.sh app /usr/bin/python3 $PWD/windows.py org.gnome.Nautilus 4; sleep 5
  ./lab.sh eval "global.V='$r'; global.BASLA = global.HAZIR = false; 1" >/dev/null
  if [ $v = film ]; then
    (for i in $(seq 80); do ./lab.sh eval 'global.HAZIR' | grep -q "'true'" && break; sleep .2; done
     ffmpeg -v error -y -f x11grab -framerate 25 -video_size 1920x1080 -i :$n -t 21 -c:v libx264 -preset ultrafast -qp 8 $B/film.mkv & sleep .5; ./lab.sh eval 'global.BASLA = true' >/dev/null; wait) & fi
  timeout 100 ./run.sh tanitim.js > $B/$v.txt 2>&1; wait; ./lab.sh stop
) & done; wait
grep -h KALDI $B/*.txt; mkdir -p $docs/en
kes() { ffmpeg -v error -y -i $B/resim/$1.png -vf "crop=$2" -frames:v 1 $docs/$1.png; ffmpeg -v error -y -i $B/en/$1.png -vf "crop=$2" -frames:v 1 $docs/en/$1.png; }
kes saat 760:420:580:0; kes durum 640:460:1280:0; kes ayarlar 480:790:1440:0; kes dock 1180:680:340:400; kes raf 900:1000:0:40
ffmpeg -v error -y -ss 0.6 -i $B/film.mkv -vf "fps=12,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" $docs/duzenler.gif
ls -la $docs $docs/en; echo "film: $B/film.mkv"
