#!/usr/bin/env bash
# ses.sh : lab.sh start'tan ÖNCE çalıştırın: sahte ses kartı (gerçek donanıma dokunmaz; oturum yöneticisi başlatılmaz)
cd "$(dirname "$0")"; T=${DAMLA_LAB:?}; mkdir -p $T/run $T/config/pipewire/pipewire.conf.d; chmod 700 $T $T/run
cat > $T/config/pipewire/pipewire.conf.d/sahte.conf <<'IN'
context.objects = [ { factory = metadata args = { metadata.name = default metadata.values = [ { key = default.audio.sink value = { name = sahte } } ] } } { factory = adapter args = { factory.name = support.null-audio-sink node.name = sahte node.description = "Sahte Hoparlör" media.class = Audio/Sink object.linger = true audio.position = [ FL FR ] monitor.channel-volumes = true } } ]
IN
./lab.sh app pipewire; sleep .5; ./lab.sh app pipewire-pulse
