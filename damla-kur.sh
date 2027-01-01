#!/usr/bin/env bash
# Damla eklentisini kurar ve etkinleştirir. Kaldırmak için: ./damla-kur.sh --kaldir
# Installs and enables the Damla extension. To remove it: ./damla-kur.sh --remove
set -euo pipefail
uuid=damla@liquidubuntu
src="$(cd "$(dirname "$0")" && pwd)/$uuid"
dest="$HOME/.local/share/gnome-shell/extensions/$uuid"
diller="$HOME/.local/share/damla/tessdata"      # ekran görüntüsü aramasının dil verisi

# Sistem dili Türkçeyse ilk, değilse ikinci metni yazar
yaz() { if [[ "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" == tr* ]]; then echo "$1"; else echo "$2"; fi; }

if [[ "${1:-}" == --kaldir || "${1:-}" == --remove ]]; then
  gnome-extensions disable "$uuid" 2>/dev/null || true
  rm -rf "$dest"
  rm -f "$diller"/{tur,eng}.traineddata "$HOME/.cache/damla/metin.json"
  rmdir -p --ignore-fail-on-non-empty "$diller" "$HOME/.cache/damla" 2>/dev/null || true
  yaz "Damla kaldırıldı." "Damla was removed."
  exit
fi

surum=$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)
[[ "$surum" == 46 ]] || yaz "Uyarı: Damla GNOME 46 (Ubuntu 24.04) için yazıldı; bulunan sürüm: ${surum:-yok}." \
  "Warning: Damla was written for GNOME 46 (Ubuntu 24.04); found version: ${surum:-none}."
command -v glib-compile-schemas >/dev/null || {
  yaz "glib-compile-schemas bulunamadı. Kurmak için: sudo apt install libglib2.0-bin" \
    "glib-compile-schemas was not found. To install it: sudo apt install libglib2.0-bin"; exit 1; }

rm -rf "$dest"
mkdir -p "$dest"
cp -r "$src"/* "$dest"/
glib-compile-schemas "$dest/schemas"

# Türkçe yazı tanıma verisi: sistemde yoksa Ubuntu'nun deposundan kullanıcı klasörüne alınır (sudo gerekmez)
dil_kur() {
  command -v tesseract >/dev/null || {
    yaz "Tesseract kurulu değil; ekran görüntülerinde arama kapalı kalır." \
      "Tesseract is not installed; searching inside screenshots stays off."; return; }
  mkdir -p "$diller"
  local sistem; sistem=$(dirname "$(find /usr/share/tesseract-ocr -name eng.traineddata 2>/dev/null | head -1)")
  for d in tur eng; do
    [[ -e "$diller/$d.traineddata" || ! -e "$sistem/$d.traineddata" ]] || ln -s "$sistem/$d.traineddata" "$diller/$d.traineddata"
  done
  [[ -e "$diller/tur.traineddata" ]] && return
  local gecici; gecici=$(mktemp -d)
  if (cd "$gecici" && apt-get download tesseract-ocr-tur >/dev/null 2>&1 && dpkg-deb -x tesseract-ocr-tur*.deb paket); then
    cp "$(find "$gecici/paket" -name tur.traineddata)" "$diller/"
    yaz "Türkçe yazı tanıma verisi alındı." "Downloaded the Turkish text recognition data."
  else
    yaz "Türkçe yazı tanıma verisi alınamadı; aramada yalnızca İngilizce yazılar doğru okunur." \
      "Could not download the Turkish text recognition data; only English text will be read correctly."
  fi
}
dil_kur

# Yeni eklentiyi kabuk ancak yeniden başlayınca görür; listeye doğrudan eklenir
/usr/bin/python3 - "$uuid" <<'PY'
import sys
from gi.repository import Gio
s = Gio.Settings.new("org.gnome.shell")
enabled = s.get_strv("enabled-extensions")
if sys.argv[1] not in enabled:
    s.set_strv("enabled-extensions", enabled + [sys.argv[1]])
    Gio.Settings.sync()
PY
if [[ "${XDG_SESSION_TYPE:-}" == wayland ]]; then
  yaz "Damla kuruldu. Oturumu kapatıp açın. Wayland'da sınanmadı; girişte \"Ubuntu on Xorg\" seçmeniz önerilir." \
    "Damla is installed. Log out and back in. It is untested on Wayland; choosing \"Ubuntu on Xorg\" at login is recommended."
else
  yaz "Damla kuruldu. Kabuğu yeniden başlatın: Alt+F2, r, Enter" "Damla is installed. Restart the shell: Alt+F2, r, Enter"
fi
