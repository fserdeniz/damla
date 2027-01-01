// V: tire ile ayrılmış seçenekler: dogrudan (dock yok), oynat, yukari, klasor, ctrl
run(async () => {
  const ding0 = Main.extensionManager.lookup("ding@lab").stateObj.data.currentProcess.subprocess.get_identifier();
  const V = global.V, H = global.stage.height, kb = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
  const key = (k, d) => kb.notify_keyval(now(), k, d ? 1 : 0), ctrl = V.includes("ctrl"), t0 = now();
  let last = ""; const trace = GLib.timeout_add(0, 40, () => { const [x, y, m] = global.get_pointer(); const s = JSON.stringify({m, or: global.get_window_actors().filter(a => a.meta_window.is_override_redirect()).map(a => [a.meta_window.get_wm_class(), a.meta_window.get_window_type(), a.visible]), odak: title(), damla: !!ext()._drops, tik: !!ext()._guide._tickId}); if (s !== last) { last = s; R.push("   " + Math.round((now() - t0) / 1000) + "ms (" + Math.round(x) + "," + Math.round(y) + ") " + s); } return !global.TRACE_END; });
  const st = () => new Error().stack.split(String.fromCharCode(10)).slice(2, 6).map(l => l.split("@")[0] + "@" + l.split("/").pop()).join(" < ");
  const stamp = () => Math.round((now() - t0) / 1000) + "ms ";
  for (const [o, n] of [[ext(), "_open"], [ext(), "_close"], [ext(), "_closed"], [ext()._guide, "_begin"], [ext()._guide, "_end"], [ext()._guide, "_bring"]]) { const f = o[n]; o[n] = function (...a) { if (n !== "_close" || ext()._drops) R.push("   " + stamp() + n + ": " + st()); return f.apply(this, a); }; }
  const wins = () => global.get_window_actors().map(a => a.meta_window).filter(w => w.get_wm_class()?.includes("Nautilus") && w.get_title());
  const sel = global.display.get_selection(); let owners = 0; sel.connect("owner-changed", (_s, t, src) => { if (t === 2 && src) owners++; });
  const [B, I] = ["Belgeler", "Indirilenler"].map(t => wins().find(w => w.get_title().includes(t)));
  B.move_resize_frame(true, 365, 106, 914, 591); I.move_resize_frame(true, 365, 697, 914, 591); await wait(700);
  const [sx, sy] = global.SRC; move(sx, sy); await wait(300);
  button(true); await wait(150); await path(sx + 60, sy + 60, 12); ok("sürükleme başladı", await until(() => owners > 0));
  try {
  if (!V.includes("dogrudan")) {
  await path(center(icon("Files"))[0], H - 1, 20); await wait(600); await path(...center(icon("Files"))); ok("damlalar", await until(() => ext()._drops?.cards.length === 2));
  if (V.includes("ikonda")) { button(false); } 
  await wait(700); const c = ext()._drops?.cards.find(c => c.window === B); if (V.includes("ikonda")) throw 0; await path(...mid(c.target)); if (V.includes("kartta")) { button(false); await wait(1500); throw 0; } ok("pencere geldi", await until(() => !ext()._drops && global.display.focus_window === B)); await wait(V.includes("hizli") ? 120 : 900);
  }
  const r = B.get_frame_rect(); R.push("hedef " + [r.x, r.y, r.width, r.height] + " imleç " + global.get_pointer().slice(0, 2));
  if (V.includes("bar")) { await path(700, 300, 10); await path(700, 12, 12); button(false); await wait(1500); throw 0; } // düz üst bara bırak (Damla yok)
  const to = V.includes("klasor") ? [260, 110] : V.includes("yukari") ? [r.width - 300, 440] : V.includes("oynat") ? [r.width - 60, r.height - 60] : null;
  if (to) { R.push("  gidiş"); await path(r.x + to[0], r.y + to[1], 15); }
  if (ctrl) { key(Clutter.KEY_Control_L, true); await wait(400); } if (!V.includes("hizli")) { await wait(300); global.SHOT = "g2"; await wait(900); }
  R.push("  bırakış"); button(false); await wait(300); if (ctrl) key(Clutter.KEY_Control_L, false); await wait(2000); global.SHOT = "g3"; await wait(900);
  } catch (e) { if (e !== 0) throw e; await wait(1000); }
  const dingPid = () => Number(Main.extensionManager.lookup("ding@lab").stateObj.data.currentProcess?.subprocess?.get_identifier() ?? 0);
  const desk = () => global.get_window_actors().some(a => a.meta_window.get_title()?.startsWith("Desktop Icons"));
  const iptal = /kartta|ikonda|bar/.test(V), yeni = dingPid() !== Number(ding0);
  if (iptal) ok("iptalden sonra simgeler yerinde", await until(() => desk() && dingPid() > 0, 4000)); else ok("başarılı bırakmada simgeler programına dokunulmuyor", !yeni);
  B.minimize(); I.minimize(); await wait(700); global.SHOT = "g4"; await wait(900);
  for (const [n, p] of [["aynı", global.SRC], ["diğer", global.SRC2]]) {
    owners = 0; move(...p); await wait(300); button(true); await wait(150); await path(p[0] + 30, p[1] + 20, 12); await wait(400); ok(n + " simge sürüklenebiliyor", owners);
    key(Clutter.KEY_Escape, true); await wait(30); key(Clutter.KEY_Escape, false); await wait(200); button(false);
    // Esc ile iptal: takılan pencere temizlenirken simgeler ne kadar yok?
    let t = 0, gone = 0; for (; t < 3200; t += 50) { if (!desk()) gone += 50; await wait(50); } R.push("  simgelerin görünmediği süre: " + gone + " ms");
  }
  global.TRACE_END = true;
});
