#!/usr/bin/env bash
# run.sh senaryo.js : açık laboratuvarda senaryoyu çalıştırır, istenen anlarda görüntü alır
cd "$(dirname "$0")"; out=${DAMLA_LAB:-${TMPDIR:-/tmp}/damla-lab-$UID}
# Uzun senaryolar D-Bus çağrısına sığmıyor; kabuk dosyadan okur
echo "(() => { $(grep -v '^//' helpers.js) $(grep -v '^ *//' "$1") ; return 1; })()" > $out/senaryo.js
./lab.sh eval "eval(new TextDecoder().decode(imports.gi.GLib.file_get_contents('$(realpath $out/senaryo.js)')[1]))" | grep -v "(true, '1')"
for i in $(seq 200); do
  s=$(./lab.sh eval 'const s = global.SHOT; global.SHOT = null; [s ?? "", global.R.at(-1)].join("|")')
  [ "$s" ] || { echo "KALDI kabuk yanıt vermiyor (çöktü?)"; ./lab.sh log; exit 1; }
  n=$(sed -E "s/.*\"([a-z0-9]*)\|.*/\1/" <<<"$s"); [[ "$s" == *'"|'* ]] || { [[ $n == x* ]] && ./lab.sh grab $out/$n.png || ./lab.sh shot $out/$n.png; }
  [[ "$s" == *BİTTİ* ]] && break; sleep .25
done
./lab.sh eval 'global.R.join(" ;; ")' | sed 's/ ;; /\n/g'; ./lab.sh log
