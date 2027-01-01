#!/usr/bin/env bash
# Damla eklentisini kurar ve etkinleştirir. Kaldırmak için: ./damla-kur.sh --kaldir
set -euo pipefail
uuid=damla@liquidubuntu
src="$(cd "$(dirname "$0")" && pwd)/$uuid"
dest="$HOME/.local/share/gnome-shell/extensions/$uuid"
diller="$HOME/.local/share/damla/tessdata"      # ekran görüntüsü aramasının dil verisi

if [[ "${1:-}" == --kaldir ]]; then
  gnome-extensions disable "$uuid" 2>/dev/null || true
  rm -rf "$dest"
  rm -f "$diller"/{tur,eng}.traineddata "$HOME/.cache/damla/metin.json"
  rmdir -p --ignore-fail-on-non-empty "$diller" "$HOME/.cache/damla" 2>/dev/null || true
  echo "Damla kaldırıldı."
  exit
fi

surum=$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)
[[ "$surum" == 46 ]] || echo "Uyarı: Damla GNOME 46 (Ubuntu 24.04) için yazıldı; bulunan sürüm: ${surum:-yok}."
command -v glib-compile-schemas >/dev/null || { echo "glib-compile-schemas bulunamadı. Kurmak için: sudo apt install libglib2.0-bin"; exit 1; }

rm -rf "$dest"
mkdir -p "$dest"
cp -r "$src"/* "$dest"/
glib-compile-schemas "$dest/schemas"

# Türkçe yazı tanıma verisi: sistemde yoksa Ubuntu'nun deposundan kullanıcı klasörüne alınır (sudo gerekmez)
dil_kur() {
  command -v tesseract >/dev/null || { echo "Tesseract kurulu değil; ekran görüntülerinde arama kapalı kalır."; return; }
  mkdir -p "$diller"
  local sistem; sistem=$(dirname "$(find /usr/share/tesseract-ocr -name eng.traineddata 2>/dev/null | head -1)")
  for d in tur eng; do
    [[ -e "$diller/$d.traineddata" || ! -e "$sistem/$d.traineddata" ]] || ln -s "$sistem/$d.traineddata" "$diller/$d.traineddata"
  done
  [[ -e "$diller/tur.traineddata" ]] && return
  local gecici; gecici=$(mktemp -d)
  if (cd "$gecici" && apt-get download tesseract-ocr-tur >/dev/null 2>&1 && dpkg-deb -x tesseract-ocr-tur*.deb paket); then
    cp "$(find "$gecici/paket" -name tur.traineddata)" "$diller/" && echo "Türkçe yazı tanıma verisi alındı."
  else
    echo "Türkçe yazı tanıma verisi alınamadı; aramada yalnızca İngilizce yazılar doğru okunur."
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
  echo "Damla kuruldu. Oturumu kapatıp açın. Wayland'da sınanmadı; girişte \"Ubuntu on Xorg\" seçmeniz önerilir."
else
  echo "Damla kuruldu. Kabuğu yeniden başlatın: Alt+F2, r, Enter"
fi
