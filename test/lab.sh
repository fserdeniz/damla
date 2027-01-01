#!/usr/bin/env bash
# Görünmez X11 ekranında, sizin ayarlarınızın kopyasıyla ayrı bir GNOME oturumu.
# DAMLA_HOME: sahte ev klasörü (gerçek dosyalarla çalışan uygulamalar için)
# DAMLA_DIL: arayüz dili (tr); en, auto
# DAMLA_SADE=1: ayarlarınız ve temanız yerine temiz bir Ubuntu (dock altta)
#   lab.sh start [GENxYÜK] | stop | eval 'js' | app komut... | shot dosya.png
here="$(cd "$(dirname "$0")" && pwd)"; T=${DAMLA_LAB:-${TMPDIR:-/tmp}/damla-lab-$UID}; D=${DAMLA_DISPLAY:-77}
genv() { [ "$DAMLA_HOME" ] && export HOME=$DAMLA_HOME; export XDG_CONFIG_HOME=$T/config XDG_DATA_HOME=$T/data XDG_CACHE_HOME=$T/cache XDG_RUNTIME_DIR=$T/run XDG_CURRENT_DESKTOP=ubuntu:GNOME XDG_SESSION_TYPE=x11 GNOME_SHELL_SESSION_MODE=ubuntu DESKTOP_SESSION=ubuntu DISPLAY=:$D GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1; unset WAYLAND_DISPLAY; [ "$1" ] || export DBUS_SESSION_BUS_ADDRESS=$(cat $T/bus 2>/dev/null); }
ev() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1"; }
case $1 in
start)
  "$0" stop; for i in $(seq 40); do [ -e /tmp/.X11-unix/X$D ] || break; sleep .2; done; X=$T/data/gnome-shell/extensions; mkdir -p $T/config/dconf $T/run $X/lab@test; chmod 700 $T $T/run
  # Ayar tanımları depoda derlenmeden durur
  [ $here/../damla@liquidubuntu/schemas/gschemas.compiled -nt $here/../damla@liquidubuntu/schemas/org.gnome.shell.extensions.damla.gschema.xml ] || glib-compile-schemas $here/../damla@liquidubuntu/schemas
  [ "$DAMLA_SADE" ] || { cp ${DAMLA_REAL:-~}/.config/dconf/user $T/config/dconf/user; ln -sfn ${DAMLA_REAL:-~}/.local/share/themes $T/data/themes; }
  ln -sfn ${DAMLA_REAL:-~}/.local/share/damla $T/data/damla
  [ "$DAMLA_SADE" ] || for u in blur-my-shell@aunetx user-theme@gnome-shell-extensions.gcampax.github.com; do ln -sfn ${DAMLA_REAL:-~}/.local/share/gnome-shell/extensions/$u $X/$u; done
  ln -sfn $here/../damla@liquidubuntu $X/damla@liquidubuntu
  # DING açılırken aynı yoldan çalışan bütün kopyalarını, gerçek oturumdakini de, öldürür.
  # Bu yüzden özgünü laboratuvarda kapalıdır; gerekirse DAMLA_EXT="'ding@lab'" ile kopyası çalışır.
  [ -d $X/ding@lab ] || { cp -r /usr/share/gnome-shell/extensions/ding@rastersoft.com $X/ding@lab; sed -i 's/ding@rastersoft.com/ding@lab/' $X/ding@lab/metadata.json; }
  echo '{"uuid":"lab@test","name":"lab","description":"-","shell-version":["46"]}' > $X/lab@test/metadata.json
  echo "import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js'; export default class extends Extension { enable() { global.context.unsafe_mode = true; } disable() {} }" > $X/lab@test/extension.js
  setsid Xvfb :$D -screen 0 ${2:-1920x1080}x24 +extension GLX +extension Composite +extension RANDR >/dev/null 2>&1 & echo $! > $T/xvfb.pid; sleep .7
  # Eklenti gerçek Resimler ve Masaüstü klasörlerini görmesin
  ev0=${DAMLA_HOME:-$T/ev}; mkdir -p $ev0/Desktop $ev0/Pictures; printf 'XDG_DESKTOP_DIR="%s"\nXDG_PICTURES_DIR="%s"\n' $ev0/Desktop $ev0/Pictures > $T/config/user-dirs.dirs
  [ "$DAMLA_SADE" ] && SADE_DEGIL= || SADE_DEGIL="'blur-my-shell@aunetx','user-theme@gnome-shell-extensions.gcampax.github.com',"
  genv new; cat > $T/inner.sh <<IN
echo "\$DBUS_SESSION_BUS_ADDRESS" > $T/bus
${DAMLA_SADE:+gsettings set org.gnome.shell.extensions.dash-to-dock dock-position BOTTOM}
gsettings set org.gnome.shell enabled-extensions "['lab@test','damla@liquidubuntu',${SADE_DEGIL}'ubuntu-dock@ubuntu.com'${DAMLA_EXT:+,$DAMLA_EXT}]"
gsettings set org.gnome.shell disabled-extensions "['ding@rastersoft.com']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version 99
# Kayıtlı pencere boyu sanal ekrandan büyükse Dosyalar tam ekran açılıp her şeyi örtüyor
gsettings reset-recursively org.gnome.nautilus.window-state
# Sizin Damla ayarlarınız sınamaları değiştirmesin
gsettings --schemadir $here/../damla@liquidubuntu/schemas reset-recursively org.gnome.shell.extensions.damla
gsettings --schemadir $here/../damla@liquidubuntu/schemas set org.gnome.shell.extensions.damla language ${DAMLA_DIL:-tr}
exec gnome-shell --x11
IN
  setsid dbus-run-session -- bash $T/inner.sh > $T/shell.log 2>&1 &
  for i in $(seq 60); do sleep .25; [ -s $T/bus ] && genv && ev 1 2>/dev/null | grep -q true && break; done; sleep 1
  # Açılış bitmeden genel bakış kapatılırsa kabuk "açılıyor" durumunda takılı kalıyor
  for i in $(seq 60); do ev 'Main.layoutManager._startingUp' | grep -q false && break; sleep .25; done; [ $i -lt 60 ] || echo "KALDI kabuk açılışı bitmedi" >&2
  ev 'Main.overview.hide(); Main.messageTray.getSources().forEach(s => s.destroy()); 1';;
stop) genv; [ -s $T/bus ] && ev 'global.context.terminate()' >/dev/null 2>&1; sleep .5; [ -f $T/xvfb.pid ] && kill $(cat $T/xvfb.pid) 2>/dev/null; rm -f $T/bus $T/xvfb.pid; true;;
eval) genv; ev "$2";;
app) shift; genv; setsid "$@" >> $T/app.log 2>&1 & ;;
shot) genv; gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Screenshot --method org.gnome.Shell.Screenshot.Screenshot false false "$2" >/dev/null;;
grab) ffmpeg -v error -y -f x11grab -video_size ${3:-1920x1080} -i :$D -frames:v 1 "$2";; # kabuğun ekran görüntüsü yolunu kullanmadan
log) grep -aiE "damla|JS ERROR" -A5 $T/shell.log | grep -av DING | head -${2:-30};;
esac
