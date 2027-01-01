run(async () => {
  const dock = [...ext()._docks.keys()][0]; const guide = ext()._guide; const shot = async n => { global.SHOT = n; await wait(900); };
  const src = win("Terminal", "Belgeler"); const f = () => src.get_frame_rect();
  const grab = async () => { Main.activateWindow(src); await wait(400); const r = f(); move(r.x + r.width / 2, r.y + 300); await wait(150); button(true); await wait(80); await path(r.x + r.width / 2 + 60, r.y + 330, 8); await wait(150); };
  const toIcon = async n => { const [x] = center(icon(n)); await path(x, global.stage.height - 1); await until(() => guide._held, 1000); await wait(300); await path(...center(icon(n))); };

  await grab(); ok("sürükleme algılandı", await until(() => !!guide._tickId, 1500));
  await toIcon("Files"); ok("dock sürüklerken açılıyor", guide._held === dock && dock._slider.slideX > 0.9, dock._slider.slideX);
  ok("damlalar çıkıyor", await until(() => ext()._drops?.cards.length === 3)); await wait(900); await shot("drag1");
  // 1: konumu imleç dışında kalan pencere
  const t1 = win("Files", "Resimler"), home = t1.get_frame_rect();
  let c = ext()._drops.cards.find(c => c.window === t1); await path(...mid(c.target)); await wait(250); ok("kart işaretleniyor", c.highlight.target === 1);
  ok("bekleyince damlalar kapanıp pencere geliyor", await until(() => !ext()._drops && title() === "Resimler")); await wait(500);
  const at = t1.get_frame_rect(), [px, py] = global.get_pointer();
  ok("pencere imlecin altında", px > at.x && px < at.x + at.width && py > at.y && py < at.y + at.height, [at.x, at.y, at.width, at.height, px, py].join()); await shot("drag2");
  await path(px + 6, py - 20, 6); await wait(200); button(false); await wait(1500);
  const back = t1.get_frame_rect(); ok("bıraktıktan sonra eski yerine dönüyor", back.x === home.x && back.y === home.y, [home.x, home.y, back.x, back.y].join());
  ok("sürükleme bitince her şey temiz", !guide._tickId && !guide._held && guide._returns.size === 0);
  // 2: küçültülmüş pencere
  await grab(); await toIcon("Files"); await until(() => ext()._drops); await wait(900);
  c = ext()._drops.cards.find(c => c.window.get_title() === "İndirilenler"); await path(...mid(c.target)); await until(() => !ext()._drops); await wait(700);
  ok("küçültülmüş pencere açıldı", !c.window.minimized && title() === "İndirilenler"); await path(global.get_pointer()[0] + 5, global.get_pointer()[1] - 15, 6); await wait(150); button(false); await wait(1300);
  // 3: vazgeçmek
  await grab(); await toIcon("Files"); await until(() => ext()._drops); await wait(700); await path(60, 300, 20); ok("uzaklaşınca kapanıyor", await until(() => !ext()._drops && !guide._held, 1500));
  button(false); await wait(700); ok("vazgeçince temiz", !guide._tickId && !guide._held);
  const flag = dock._ignoreHover; dock._updateDashVisibility(); ok("dock kendi hesapladığı durumda", dock._ignoreHover === flag, flag);
  // 4: sürüklemesiz kullanım
  move(900, 300); await wait(400); for (let i = 0; i < 5; i++) await path(center(icon("Files"))[0], global.stage.height - 2 - i, 3);
  dock._animateIn(0.1, 0); await wait(400); over(icon("Files")); ok("normal kullanım bozulmadı", await until(() => ext()._drops?.cards.length === 3)); move(900, 200); await until(() => !ext()._drops);
});
