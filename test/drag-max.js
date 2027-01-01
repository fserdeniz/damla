run(async () => {
  const sabit = new imports.gi.Gio.Settings({schema_id: "org.gnome.shell.extensions.dash-to-dock"}).get_boolean("dock-fixed"); // Ubuntu varsayılanında dock hiç gizlenmez
  const dock = [...ext()._docks.keys()][0], guide = ext()._guide, H = global.stage.height;
  const src = win("Terminal", "Belgeler"), dst = win("Files", "Belgeler"), small = win("Files", "Resimler");
  for (const w of [dst, src]) { Main.activateWindow(w); w.maximize(3); await wait(500); }
  move(900, 400); ok("büyütülmüş pencerede dock gizli", sabit || await until(() => dock._slider.slideX < 0.05), dock._slider.slideX);
  const grab = async () => { Main.activateWindow(src); await wait(500); move(900, 400); await wait(150); button(true); await wait(80); await path(960, 440, 8); await wait(150); };
  const pick = async w => { const x = center(icon("Files"))[0]; await path(x, H - 1); ok("gizli dock açılıyor", await until(() => dock._slider.slideX > 0.95, 1500), dock._slider.slideX);
    await path(...center(icon("Files"))); ok("damlalar çıkıyor", await until(() => ext()._drops?.cards.length === 3)); await wait(900); ok("dock açık kalıyor", dock._slider.slideX > 0.95);
    await path(...mid(ext()._drops.cards.find(c => c.window === w).target)); ok("pencere geliyor", await until(() => !ext()._drops && global.display.focus_window === w)); await wait(500); };
  await grab(); await pick(dst); const r = dst.get_frame_rect(); ok("büyütülmüş hedef taşınmıyor", dst.get_maximized() === 3 && guide._returns.size === 0);
  await path(900, 500, 6); await wait(150); button(false); await wait(1200);
  await grab(); await pick(small); const [x, y] = global.get_pointer(); await path(x + 5, y - 15, 5); await wait(150); button(false); await wait(1300);
  move(900, 300); Main.activateWindow(src); ok("dock sonra yine gizleniyor", sabit || await until(() => dock._slider.slideX < 0.05), dock._slider.slideX);
  // metin seçimi gibi sürükle-bırak olmayan hareket dock'u açmamalı
  move(300, 20); button(true); await wait(50); await path(900, H - 1); await wait(600); ok("sürükle-bırak değilse tetiklenmiyor", !guide._tickId && !guide._held); await path(900, 500); await wait(200); button(false); await wait(200);
  ok("fare serbest", Main.modalCount === 0);
  for (const w of [src, dst]) w.unmaximize(3); await wait(500);
});
