// Pencereleri camla birleştirme. global.V: birles boyut birlikte ayril uyg dosya
run(async () => {
  const V = global.V, B = () => ext()._bonds, F = w => { const r = w.get_frame_rect(); return {x: r.x, y: r.y, w: r.width, h: r.height, r: r.x + r.width, b: r.y + r.height}; };
  const s = w => { const f = F(w); return [f.x, f.y, f.w, f.h].join(); }, shot = async n => { global.SHOT = n; await wait(900); };
  const {Meta} = imports.gi, still = () => B().links.every(l => !l.glass.moving);
  const named = t => global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class()?.toLowerCase().includes(t) && w.get_window_type() === 0);
  const [A, C, D] = V === "uyg" ? [named("nautilus"), named("terminal"), named("duz")] : ["Belgeler", "Resimler", "İndirilenler"].map(t => win("Files", t));
  for (const w of [A, C, D]) w.unminimize(); await wait(500);
  const put = async (w, x, y, W = null, H = null) => { const f = F(w); w.move_resize_frame(true, x, y, W ?? f.w, H ?? f.h); await wait(350); };
  // Başlık çubuğundan gerçek fareyle sürükleme; yavaş: bırakmadan önce bekle
  const hold = async w => { Main.activateWindow(w); await wait(300); const f = F(w); move(f.x + 90, f.y + 22); await wait(150); button(true); await wait(60); await path(f.x + 96, f.y + 28, 4); await wait(120); };
  const drag = async (w, x, y, slow = true, n = 25) => { await hold(w); const f = F(w), [px, py] = global.get_pointer(); await path(px + x - f.x, py + y - f.y, n); if (slow) await wait(450); };
  const drop = async () => { button(false); await wait(700); };
  const joined = (...ws) => B().links.length >= ws.length - 1 && B().group(ws[0]).length === ws.length && ws.every(w => B().group(ws[0]).includes(w));
  const gap = (a, b) => F(b).x - F(a).r, gapY = (a, b) => F(b).y - F(a).b;
  const pair = async () => { await put(D, 1700, 850); D.minimize(); await put(A, 200, 200, 800, 560); await put(C, 1300, 260, 800, 560); await drag(C, F(A).r + 20, 210); await drop(); return joined(A, C); };
  ok("yaslama eklentisi de çalışıyor", Main.extensionManager.lookup("tiling-assistant@ubuntu.com")?.state === 1);

  if (V === "birles") {
    D.minimize(); await put(A, 200, 200, 800, 560); await put(C, 1300, 260, 800, 560);
    await drag(C, F(A).r + 160, 300); ok("uzaktayken cam yok", !B()._preview); await path(global.get_pointer()[0] - 138, global.get_pointer()[1] - 88, 15); ok("yavaşlayınca damla beliriyor", await until(() => B()._preview)); await wait(500); await shot("b1");
    await path(global.get_pointer()[0] + 120, global.get_pointer()[1], 10); ok("uzaklaşınca damla gidiyor", await until(() => !B()._preview)); await path(global.get_pointer()[0] - 120, global.get_pointer()[1], 10); await until(() => B()._preview); await wait(200);
    const a0 = s(A); await drop(); ok("bırakınca birleşiyor", joined(A, C), B().links.length); ok("aralık 12, üstler hizalı", gap(A, C) === 12 && F(A).y === F(C).y, gap(A, C) + " " + F(A).y + " " + F(C).y); ok("öteki yerinden oynamadı", s(A) === a0, s(A)); ok("cam duruluyor", await until(still)); await shot("b2");
    const c0 = F(C), a1 = F(A); await drag(A, 420, 420, false); await wait(60); ok("sürüklerken birlikte", gap(A, C) === 12 && F(A).y === F(C).y, gap(A, C)); await shot("b3"); await drop(); ok("birlikte taşındı", F(C).x - c0.x === F(A).x - a1.x && F(C).y - c0.y === F(A).y - a1.y && F(A).x !== a1.x && joined(A, C), s(A) + " " + s(C)); ok("boyları aynı", F(A).w === a1.w && F(C).w === c0.w && F(C).h === c0.h);
    await drag(C, F(C).x - 100, 60, false); await drop(); ok("ötekinden tutunca da", gap(A, C) === 12 && F(A).y === F(C).y && joined(A, C), s(A) + " " + s(C));
    // Hızlı bırakınca birleşmez
    D.unminimize(); await put(D, 400, 1000, 760, 400); const n = B().links.length; await drag(D, F(A).x, F(A).b + 16, false, 6); button(false); await wait(500); ok("hızla bırakılan birleşmiyor", B().links.length === n, B().links.length);
    await drag(D, F(A).x + 15, F(A).b + 20); ok("alta yanaşınca damla", await until(() => B()._preview)); await drop(); ok("üçüncüsü alta birleşiyor", joined(A, C, D) && gapY(A, D) === 12 && F(D).x === F(A).x, s(A) + " " + s(D)); await until(still); await shot("b4");
    const before = [A, C, D].map(F); await drag(D, F(D).x + 300, F(D).y - 60, false); await drop(); ok("üçü birlikte", [A, C, D].every((w, i) => F(w).x - before[i].x === F(D).x - before[2].x && F(w).y - before[i].y === F(D).y - before[2].y), [A, C, D].map(s).join(" | "));
    await drag(D, F(D).x, 300, false); await drop(); ok("üst bara dayanınca dizilim bozulmuyor", joined(A, C, D) && F(A).y >= 32 && gapY(A, D) === 12 && gap(A, C) === 12 && F(A).y === F(C).y, [A, C, D].map(s).join(" | ")); await until(still); await shot("b5");
  } else if (V === "boyut") {
    ok("hazırlık", await pair()); await put(A, 200, 200); await wait(300); ok("dışarıdan taşınınca yine yan yana", joined(A, C) && gap(A, C) === 12, B().links.length + " " + gap(A, C));
    const seam = () => B().links[0].glass.seam, at = () => [seam().start + 6, seam().from + 120]; let from = at(); const a0 = F(A), c0 = F(C);
    move(...at()); ok("üstüne gelince düğme", await until(() => B()._button.visible)); await wait(500); await shot("b1");
    button(true); await wait(60); await path(from[0] + 150, from[1], 15); await wait(200); await shot("b2"); button(false); await wait(500); ok("camı sürükleyince pay değişiyor", Math.abs(F(A).w - a0.w - 150) <= 2 && F(C).r === c0.r && gap(A, C) === 12 && F(A).x === a0.x, s(A) + " " + s(C)); ok("hâlâ birleşik", joined(A, C));
    move(...at()); await wait(300); button(true); await wait(60); await path(F(C).r + 200, at()[1], 20); await wait(300); button(false); await wait(500); ok("en küçük boyda cam duruyor", gap(A, C) === 12 && Math.abs(F(C).r - c0.r) <= 1 && F(C).w >= 100 && F(C).w < 500 && F(A).x === a0.x, s(A) + " " + s(C)); await shot("b3");
    move(...at()); await wait(300); button(true); await wait(60); await path(1000, at()[1], 20); await wait(200); button(false); await wait(500);
    // Pencerenin kendi kenarından
    const a1 = F(A), c1 = F(C); ok("boylar eşit başlıyor", a1.h === c1.h && a1.y === c1.y, s(A) + " " + s(C)); Main.activateWindow(A); await wait(200); move(a1.x + 300, a1.b + 2); await wait(200); button(true); await wait(80); await path(a1.x + 300, a1.b + 122, 15); await wait(300); button(false); await wait(500);
    ok("alt kenar birlikte", F(A).h > a1.h + 90 && F(A).b === F(C).b && F(A).y === F(C).y, s(A) + " " + s(C));
    const c2 = F(C), a2 = F(A); Main.activateWindow(C); await wait(200); move(c2.r + 2, c2.y + 200); await wait(200); button(true); await wait(80); await path(c2.r + 102, c2.y + 200, 12); await wait(200); button(false); await wait(500); ok("dış kenar yalnızca kendisi", F(C).w > c2.w + 70 && F(A).w === a2.w && gap(A, C) === 12, s(A) + " " + s(C));
    C.move_resize_frame(false, F(C).x - 30, F(C).y, F(C).w + 30, F(C).h); ok("uygulama kendi büyüyünce aralık düzeliyor", await until(() => gap(A, C) === 12) && joined(A, C), gap(A, C)); await until(still); await shot("b4"); move(1200, 1400);
  } else if (V === "birlikte") {
    ok("hazırlık", await pair()); D.unminimize(); await wait(500); await put(D, 700, 350); Main.activateWindow(D); await wait(500);
    const top = (...ws) => global.display.sort_windows_by_stacking([A, C, D]).slice(-ws.length).every(w => ws.includes(w)), g = () => B().links[0].glass, h = () => B()._handles.get(B().links[0]);
    const above = (x, y) => { const o = global.window_group.get_children(); return o.indexOf(x) > o.indexOf(y); }; ok("üstteki pencere camı örtüyor", above(D.get_compositor_private(), g().actor) && !h().visible); await shot("b1");
    move(F(A).x + 200, F(A).y + 300); await wait(150); await click(); ok("birine basınca ikisi öne geliyor", await until(() => top(A, C)) && global.display.focus_window === A); await wait(300); ok("cam da önde, tutulabilir", above(g().actor, D.get_compositor_private()) && h().visible); await shot("b2");
    const place = s(A) + s(C); A.minimize(); ok("birlikte küçülüyor", await until(() => C.minimized) && !D.minimized); await wait(500); ok("cam gizli", !g().actor.visible && !h().visible);
    Main.activateWindow(C); ok("birlikte dönüyor", await until(() => !A.minimized && !C.minimized)); await wait(700); ok("yerleri aynı, cam geri geldi", s(A) + s(C) === place && g().actor.visible && joined(A, C) && top(A, C), s(A) + s(C)); await shot("b3");
    A.maximize(3); await wait(600); ok("tam ekran olunca cam gizli", !g().actor.visible && joined(A, C)); A.unmaximize(3); await wait(900); ok("eski boya dönünce yine birleşik", joined(A, C) && g().actor.visible && s(A) + s(C) === place, s(A) + s(C));
    Main.overview.show(); await wait(900); ok("genel bakışta tutamak yok", !h().visible); Main.overview.hide(); await wait(900); ok("çıkınca geri geliyor", h().visible);
    const wm = global.workspace_manager; if (wm.n_workspaces > 1) { A.change_workspace_by_index(1, false); await wait(400); ok("masaüstü değişince öteki de gidiyor", C.get_workspace().index() === 1 && !h().visible); wm.get_workspace_by_index(1).activate(global.get_current_time()); await wait(900); ok("orada cam görünüyor", g().actor.visible && h().visible && joined(A, C)); }
    const foreign = new Set(global.window_group.get_children().filter(c => c !== g().actor)); const M = Main.extensionManager, U = "damla@liquidubuntu"; M.disableExtension(U); await wait(400); ok("kapanınca iz kalmıyor", !ext()._bonds && global.window_group.get_children().every(c => foreign.has(c) || String(c).includes("Gjs_extension")), global.window_group.get_children().filter(c => !foreign.has(c)).map(c => c + "|" + c.metaWindow?.get_title() + "|" + c.metaWindow?.get_wm_class()).join()); M.enableExtension(U); await wait(800); ok("kilitten dönünce birleşik", joined(A, C)); await shot("b4");
    C.delete(global.get_current_time()); ok("biri kapanınca cam kopuyor", await until(() => B().links.length === 0 && B()._leaving.size === 0 && B()._windows.size === 0)); await wait(300); ok("öteki yerinde", !A.minimized);
  } else if (V === "uyg") {
    const top = async w => { Main.activateWindow(w); await wait(300); const f = F(w); move(f.x + f.w * .3, f.y + 14); await wait(150); button(true); await wait(60); await path(f.x + f.w * .3 + 6, f.y + 20, 4); await wait(150); };
    const bring = async (w, x, y) => { await top(w); const f = F(w), [px, py] = global.get_pointer(); await path(px + x - f.x, py + y - f.y, 25); await wait(500); await drop(); };
    await put(A, 150, 200, 900, 600); await put(C, 1500, 300, 800, 500); await put(D, 900, 950, 600, 350);
    await bring(C, F(A).r + 20, 210); ok("Terminal Dosyalar ile birleşiyor", joined(A, C) && gap(A, C) === 12, s(A) + " " + s(C)); await until(still);
    const d0 = F(D); await bring(D, F(A).x + 10, F(A).b + 20); ok("sistem çerçeveli pencere de", joined(A, C, D) && gapY(A, D) === 12, s(A) + " " + s(D) + " " + s(d0 && D)); await until(still); await shot("b1");
    const l = B().links.find(l => l.axis === "x").glass.seam, c0 = F(C), p = [l.start + 6, l.from + 100]; move(...p); await wait(300); button(true); await wait(60); await path(p[0] + 133, p[1], 15); await wait(300); button(false); await wait(700); ok("terminalle pay değişiyor", gap(A, C) === 12 && F(A).w > 980 && Math.abs(F(C).r - c0.r) <= 25, s(A) + " " + s(C));
    const a = F(A), dd = F(D); await bring(D, F(D).x + 120, F(D).y + 60); ok("üçü birlikte", F(A).x - a.x === F(D).x - dd.x && F(A).y - a.y === F(D).y - dd.y && F(A).x !== a.x && gap(A, C) === 12 && gapY(A, D) === 12, [A, C, D].map(s).join(" | ")); await until(still); await shot("b2");
  } else if (V === "dosya") {
    ok("hazırlık", await pair()); D.minimize(); const guide = ext()._guide, src = win("Terminal", "Belgeler"), place = s(A) + s(C); await put(src, 700, 850, 900, 420); Main.activateWindow(src); await wait(400);
    const r = F(src); move(r.x + 300, r.y + 200); await wait(150); button(true); await wait(80); await path(r.x + 360, r.y + 230, 8); await wait(150); const [ix] = center(icon("Files")); await path(ix, global.stage.height - 1); await until(() => guide._held, 1000); await wait(300); await path(...center(icon("Files"))); await until(() => ext()._drops?.cards.length === 3); await wait(900);
    await path(...mid(ext()._drops.cards.find(c => c.window === C).target)); ok("pencere imlece geliyor", await until(() => guide.isAway(C))); await wait(500); ok("bu sırada cam gizli, bağ duruyor", joined(A, C) && !B().links[0].glass.actor.visible); await shot("b1"); await path(global.get_pointer()[0] + 6, global.get_pointer()[1] - 20, 6); await wait(200); button(false); await wait(1800);
    ok("bırakınca yerine dönüyor, hâlâ birleşik", !guide.isAway(C) && s(A) + s(C) === place && joined(A, C) && B().links[0].glass.actor.visible, s(A) + s(C)); await shot("b2");
  } else {
    ok("hazırlık", await pair()); const g = B().links[0].glass, seam = g.seam, mid = [seam.start + 6, seam.from + seam.length / 2], a0 = s(A), c0 = s(C);
    move(mid[0], mid[1] + 3); ok("makas beliriyor", await until(() => B()._button.visible)); await wait(300); await click(); ok("basınca ayrılıyor", await until(() => !B().links.length)); ok("cam kopup gidiyor", await until(() => !B()._leaving.size)); await wait(300); ok("yerlerinden oynamadılar", s(A) === a0 && s(C) === c0); ok("düğme kalmadı", !B()._button.visible && !B()._handles.size && !B()._windows.size);
    await drag(C, 1400, 500, false); await drop(); ok("artık ayrı taşınıyor", s(A) === a0 && F(C).x !== 1012, s(A));
    ok("yeniden birleşiyor", await pair()); A.move_frame(true, 200, 1000); await wait(600); ok("uzağa alınan ayrılıyor", !B().links.length);
    ok("yine birleşik", await pair()); await drag(A, 2, 500, false); await path(1, 700, 10); await wait(600); button(false); await wait(1200); ok("ekran kenarına yaslanan ayrılıyor", A.isTiled ? !B().links.length : joined(A, C), A.isTiled + " " + s(A) + " " + s(C) + " " + B().links.length); await shot("b1"); ok("öteki görünür yerde", F(C).r > 100, s(C));
  }
  move(1280, 1430); ok("sonunda sürükleme kalmadı", !B()._grab && !B()._drag && !B()._preview && !B()._tickId);
});
