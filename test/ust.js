run(async () => {
  const bar = () => ext()._topBar, area = Main.panel.statusArea, clock = area.dateMenu, qs = area.quickSettings, D = global.stage.width;
  const settled = () => bar().drop && !bar().drop._timeline.is_playing(), closed = () => !bar().drop && !bar()._closing.size;
  const at = a => center(a), open = async b => { move(D / 2, 700); await until(closed); await wait(200); move(...at(b)); await until(settled, 12000); return bar().drop; };
  const parts = () => Main.uiGroup.get_children().filter(x => !x.style_class?.includes("dash-label")).length; // dock etiketleri sonradan oluşur
  const n0 = parts();
  let d = await open(clock); ok("saat damlası açılıyor, sonra duruyor", d?.button === clock && settled()); const c = d._content;
  ok("saat ve tarih dolu", /^[0-9]+:[0-9]{2}/.test(c._time.text) && c._date.text.length > 4, c._time.text + "|" + c._date.text);
  ok("damla barın altında, ekranın içinde", d.target.y > Main.panel.height && d.target.x >= 10 && Math.abs(d.target.x + d.target.width / 2 - at(clock)[0]) < 2);
  global.SHOT = "u1"; await wait(900);
  ok("çalan parça görünüyor", c._title?.text.startsWith("Uzun"), c._title?.text);
  await path(...at(c._play)); await wait(250); ok("imleç damladayken açık", bar().drop === d); await click(); ok("duraklatma", await until(() => c._player.status === "Paused" && c._play.child.icon_name.includes("start")));
  move(...at(c._next)); await wait(150); await click(); ok("sonraki parça", await until(() => c._title.text === "Kara Toprak")); await click(); await wait(500); global.SHOT = "u2"; await wait(900);
  ok("uzun ad kartı genişletmiyor", d.target.width === 400, d.target.width);
  move(D / 2, 700); ok("uzaklaşınca kapanıyor", await until(closed)); ok("artık kalmıyor", parts() === n0, parts() + " / " + n0);
  d = await open(qs); const s = d._content; ok("durum damlası ekranın içinde", d.button === qs && d.target.x + d.target.width <= D - 9); ok("pil görünüyor", s._batteryBox.visible && /%[0-9]/.test(s._batteryPercent.text), s._batteryPercent?.text);
  ok("ses satırı görünüyor", s._volumeRow.visible); global.SHOT = "u3"; await wait(900);
  if (s._volumeRow.visible) {
    const [x, y] = s._slider.get_transformed_position(), [w, h] = s._slider.get_transformed_size(); move(x + w * .5, y + h / 2); await wait(150); button(true); await wait(60); await path(x + w * .25, y + h / 2); await path(x + w * .25, 700); await wait(700);
    ok("kaydırıcı sürüklenirken kapanmıyor", bar().drop === d); const v = s._stream.volume / s._mixer.get_vol_max_norm(); ok("ses ayarlanıyor", Math.abs(v - .25) < .06, v); button(false); ok("bırakınca kapanıyor", await until(closed));
    d = await open(qs); const s2 = d._content; move(...at(s2._mute)); await wait(150); await click(); ok("sessize alma", await until(() => s2._stream.is_muted && s2._volumeText.text === "%0"), s2._volumeText.text); await click(); ok("sesi geri açma", await until(() => !s2._stream.is_muted));
  }
  await open(clock); move(...at(qs)); ok("saatten duruma geçiyor", await until(() => bar().drop?.button === qs)); 
  await open(clock); move(...at(clock)); await click(); ok("tıklayınca Ubuntu takvimi açılıyor", await until(() => clock.menu.isOpen && !bar().drop)); await wait(700); ok("menü açıkken damla çıkmıyor", !bar().drop); clock.menu.close(); await wait(900); ok("menü kapanınca damla çıkmıyor", !bar().drop);
  move(D / 2, 700); await wait(300); move(...at(clock)); await wait(120); move(D / 2, 700); await wait(700); ok("üzerinden geçmek açmıyor", !bar().drop);
  await open(clock); const m = Main.extensionManager, U = "damla@liquidubuntu"; m.disableExtension(U); await wait(400); ok("açıkken kapatma temiz", !ext()._topBar && parts() <= n0, !!ext()._topBar + " " + parts() + " " + n0 + " " + Main.uiGroup.get_children().slice(-6).map(a => a + "").join()); m.enableExtension(U); await wait(800);
  ok("yeniden etkinleşince çalışıyor", !!(await open(clock))); move(D / 2, 700); await until(closed);
});
