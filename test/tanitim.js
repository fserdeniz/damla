// README görüntüleri. global.V: resim en film. en: İngilizce arayüzle resim Ağ adı ve pil sahtedir; gerçek bilgiler görüntüye girmez.
run(async () => {
  const EN = ext().getSettings().get_string("language") === "en";
  const E = ext, W = global.stage.width, H = global.stage.height, SA = Main.panel.statusArea, TB = () => E()._topBar, B = () => E()._bonds, AR = () => E()._arranger, shot = async n => { global.SHOT = n; await wait(900); };
  const settled = () => TB().drop && !TB().drop._timeline.is_playing(), away = async () => { move(W / 2, H * .55); await until(() => !TB().drop && !TB()._closing.size); await wait(400); }, calm = () => !AR().busy && !B()._held.size && B().links.every(l => !l.glass.moving);
  const [A, D, C, G] = (EN ? ["Documents", "Downloads", "Pictures", "Music"] : ["Belgeler", "İndirilenler", "Resimler", "Müzik"]).map(t => win("Files", t)), put = (w, x, y, a, b) => w.move_resize_frame(true, x, y, a, b); D.minimize(); await wait(500);
  Object.defineProperty(TB()._battery, "state", {get: () => ({percent: 82, text: EN ? "4 h 10 min left" : "4 sa 10 dk kaldı", charging: false, low: false, icon: "battery-level-80-symbolic"})});
  const wifi = SA.quickSettings._network._wirelessToggle; const net = EN ? "Home" : "Ev Ağı"; if (wifi) wifi.subtitle = net;
  if (global.V === "resim") {
    put(A, 140, 120, 900, 620); put(C, 1060, 260, 700, 560); G.minimize(); await wait(700);
    move(...center(SA.dateMenu)); await until(settled, 9000); await wait(700); await shot("saat"); await away();
    move(...center(SA.quickSettings)); await until(settled, 9000); await wait(300); const c = TB().drop._content, t = c.tiles.tiles.find(x => x.item === wifi); if (wifi) { wifi.subtitle = net; await wait(200); } await shot("durum"); move(...center(c.settings)); await wait(150); await click(); await until(() => c.page && settled()); move(TB().drop.target.x + 190, TB().drop.target.y + 30); await wait(400); await shot("ayarlar"); await away();
    const dock = [...E()._docks.keys()][0]; over(icon("Files")); await until(() => E()._drops?.cards.length === 4, 5000); await wait(1200); await shot("dock"); await away(); await until(() => !E()._drops);
    const SH = () => E()._shelf; await until(() => SH()._known); move(1, SH()._nub.y + 30); await until(() => SH().drop, 4000); await wait(1400); move(130, 420); await wait(700); await shot("raf"); await away();
  } else {
    G.unminimize(); put(A, 160, 110, 900, 600); put(C, 760, 260, 900, 560); put(G, 1180, 420, 560, 520); await wait(900); global.HAZIR = true; await until(() => global.BASLA, 9000); await wait(500);
    const mid2 = l => { const m = l.glass.seam, a = m.start + m.gap / 2, b = m.from + m.length / 2; return l.axis === "x" ? [a, b] : [b, a]; }, cell = k => B()._button.get_children().find(c => c.action === k);
    AR().arrange("columns"); await until(calm); await wait(700); const pick = async k => { const l = B().links.find(x => x.axis === "x" && x.glass.seam.length > 400); await path(...mid2(l), 22); await until(() => B()._button.visible); await wait(450); await path(...center(cell(k)), 8); await wait(350); await click(); await wait(200); await until(calm); await wait(650); };
    await pick("main"); await pick("bento"); await pick("main"); const l = B().links.find(x => x.axis === "x"); const [x, y] = mid2(l); await path(x, y + 140, 14); await wait(300); button(true); await wait(60); await path(x - 330, y + 140, 45); await path(x - 120, y + 140, 30); await wait(100); button(false); await wait(900);
  }
});
