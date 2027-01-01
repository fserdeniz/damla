#!/usr/bin/env bash
# film.sh çıktı.png [ekran] : gerçek uygulamalarla düzen değişimini ve cam sürüklemeyi kare kare kaydeder
set -u; cd "$(dirname "$0")"; out=$1; B=$(mktemp -d "${TMPDIR:-/tmp}/damla-film.XXXX") || exit 1
export DAMLA_LAB=$B/lab DAMLA_DISPLAY=${2:-140} DAMLA_REAL=$HOME DAMLA_HOME=$B/lab/home DAMLA_EXT="'tiling-assistant@ubuntu.com'"; mkdir -p $DAMLA_HOME/Belgeler/{Bir,İki,Üç}
trap './lab.sh stop' EXIT
./lab.sh start 1920x1080 >/dev/null 2>&1
./lab.sh app nautilus --new-window $DAMLA_HOME/Belgeler; ./lab.sh app gnome-terminal -- bash -c 'ls -l /usr/bin | head -60; cat'
for i in $(seq 60); do ./lab.sh eval 'global.get_window_actors().filter(a => a.metaWindow.get_window_type() === 0 && a.metaWindow.get_wm_class()).length' | grep -q "'2'" && break; sleep .25; done; sleep 2
js() { ./lab.sh eval "(() => { $(grep -v '^//' helpers.js) $1; return 1; })()" >/dev/null; }
ceksene() { ffmpeg -v error -y -f x11grab -framerate 30 -video_size 1920x1080 -i :$DAMLA_DISPLAY -t $2 $B/$1-%03d.png & f=$!; sleep .35; }
js 'move(960, 1070); ext()._arranger.arrange("main")'; sleep 1.8
ceksene a 1.3; js 'ext()._arranger.arrange("bento")'; wait $f
sleep 1; js 'global.S = ext()._bonds.links[0].glass.seam; move(global.S.start + 6, global.S.from + 120)'; sleep .6
ceksene b 1.8; js 'run(async () => { button(true); await wait(40); await path(global.S.start + 486, global.S.from + 120, 45); await wait(100); button(false); })'; wait $f
sleep 1; js 'const w = global.get_window_actors().map(a => a.meta_window).find(w => /Nautilus/.test(w.get_wm_class())); w.maximize(3); w.raise()'; sleep 1.2   # tam ekrandan düzene
ceksene c 1.5; js 'ext()._arranger.arrange("main")'; wait $f
ffmpeg -v error -y -i $B/c-%03d.png -vf "select='between(n,9,44)*not(mod(n,3))',scale=620:-1,tile=4x3" -frames:v 1 ${out%.png}-c.png
ffmpeg -v error -y -i $B/a-%03d.png -vf "select='between(n,9,32)*not(mod(n,2))',scale=620:-1,tile=4x3" -frames:v 1 ${out%.png}-a.png
ffmpeg -v error -y -i $B/b-%03d.png -vf "select='between(n,9,52)*not(mod(n-9,4))',scale=620:-1,tile=4x3" -frames:v 1 ${out%.png}-b.png
echo "kareler: $B"
