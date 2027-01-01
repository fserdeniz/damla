run(async () => {
  const open = async n => { move(900, 200); await wait(450); [...ext()._docks.keys()][0]._animateIn(0.1, 0); await wait(250); over(icon(n)); await until(() => ext()._drops && !ext()._drops._timeline.is_playing(), 4000); return ext()._drops; };
  const closed = () => !ext()._drops && ext()._closingDrops.size === 0;
  let d = await open("Files"); const n0 = d?.cards.length; ok("açılıyor, sonra hareketsiz", n0 === 3 && !d._timeline.is_playing(), n0);
  let c = d.cards[0]; const w = c.window; move(...mid(c.target)); ok("gerçek boy önizleme", await until(() => d._peekActor, 1500));
  await click(); ok("tıklayınca pencereye geçiyor", await until(() => global.display.focus_window === w && closed()));
  d = await open("Files"); over(icon("Terminal")); ok("ikon değişince taşınıyor", await until(() => ext()._drops?.icon === icon("Terminal"))); move(900, 200); ok("uzaklaşınca kapanıyor", await until(closed));
  d = await open("Files"); await click(3); await wait(700); ok("sağ tık menüsü", icon("Files")._menu?.isOpen && !ext()._drops); icon("Files")._menu?.close(); await wait(400);
  for (let i = 0; i < 6; i++) { over(icon(i % 2 ? "Files" : "Terminal")); await wait(170 + 40 * i); } move(900, 200); ok("hızlı geçişlerde artık kalmıyor", await until(closed));
  d = await open("Files"); const k = Main.uiGroup.get_children().length; const m = Main.extensionManager; m.disableExtension("damla@liquidubuntu"); await wait(500); ok("açıkken kapatma temiz", ext()._drops === null && ext()._guide === null && Main.uiGroup.get_children().length < k);
  m.enableExtension("damla@liquidubuntu"); await wait(800); d = await open("Files"); ok("yeniden etkinleşince çalışıyor", d?.cards.length === 3);
  move(...mid(d.cards[0].target)); await wait(400); const [bx, by] = d.cards[0].close.get_transformed_position(); move(bx + 9, by + 9); await wait(250); await click(); await wait(1000); ok("çarpı tek pencere kapatıyor", ext()._drops === d && d.cards.length === 2, d.cards.length); move(900, 200); await until(closed);
});
