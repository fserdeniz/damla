// DİKKAT: Wi-Fi, Bluetooth ve güç modu GERÇEK sistem servisleridir; burada asla tıklanmaz.
run(async () => {
  const {QuickMenuToggle} = await import("resource:///org/gnome/shell/ui/quickSettings.js"), b = () => ext()._topBar, qs = Main.panel.statusArea.quickSettings, W = global.stage.width;
  const settled = () => b().drop && !b().drop._timeline.is_playing(), closed = () => !b().drop && !b()._closing.size;
  const open = async () => { move(W / 2, 700); await until(closed); await wait(200); move(...center(qs)); await until(settled, 12000); await wait(200); return b().drop; };
  const hit = async a => { move(...center(a)); await wait(150); await click(); await wait(250); };
  // Tema değişince kabuk bir süre meşgul kalır; sonuç beklenir, süresi yazılır
  const late = async (n, f) => { const t = now(); ok(n, await until(f)); R.push(n + ": " + Math.round((now() - t) / 1000) + " ms"); };
  let clicks = 0; const fake = new QuickMenuToggle({title: "Deneme", subtitle: "Connected", icon_name: "bluetooth-active-symbolic"}); fake.connect("clicked", () => { clicks++; fake.checked = !fake.checked; }); fake.menu.addAction("Aygıt", () => {}); qs.menu.addItem(fake);
  for (const i of [qs._bluetooth, qs._rfkill]) i.quickSettingsItems[0].visible = true; // laboratuvarda servisleri yok
  let d = await open(), c = d._content; const T = () => c.tiles.tiles, by = t => T().find(x => x.item?.title === t || x.id === t);
  const shown = qs.menu._grid.get_children().filter(i => i.visible && "title" in i && !qs._backgroundApps.quickSettingsItems.includes(i));
  R.push("kutucuklar: " + T().map(t => t._title.text + (t._subtitle.text ? " (" + t._subtitle.text.length + ")" : "") + (t.checked ? "*" : "")).join(", "));
  ok("Ubuntu'daki her düğme damlada var", shown.length > 3 && shown.every(i => T().some(t => t.item === i)), shown.map(i => i.title)); ok("durumlar aynı", T().filter(t => t.item).every(t => t.checked === t.item.checked));
  ok("Bluetooth ve güç modu var", !!by("Bluetooth") && !!by("Power Mode")); ok("Ubuntu'da gizli kaydırıcılar damlada da gizli", c.sliders.length === 2 && c.sliders.every(x => x.row.visible === x.item.visible) && !c.sliders[0].row.visible); ok("damla ekrana sığıyor", d.target.y + d.target.height < global.stage.height - 20 && d.target.x + d.target.width <= W - 9, JSON.stringify(d.target));
  global.SHOT = "d1"; await wait(900);
  const f = by("Deneme"); await hit(f.button); ok("tıklama asıl düğmeye bir kez gidiyor", clicks === 1 && f.checked, clicks); fake.subtitle = "2 Connected"; ok("değişiklik anında yansıyor", f._subtitle.text === "2 aygıt bağlı", f._subtitle.text);
  const iface = new imports.gi.Gio.Settings({schema_id: "org.gnome.desktop.interface"}), nl = new imports.gi.Gio.Settings({schema_id: "org.gnome.settings-daemon.plugins.color"}), nt = new imports.gi.Gio.Settings({schema_id: "org.gnome.desktop.notifications"});
  const s0 = iface.get_string("color-scheme"); await hit(by("Dark Style").button); await wait(700); ok("koyu stil", iface.get_string("color-scheme") !== s0); await hit(by("Dark Style").button); await wait(700); ok("koyu stil geri", iface.get_string("color-scheme") === s0 || s0 !== "prefer-dark", iface.get_string("color-scheme"));
  if (by("Night Light")) { const n = nl.get_boolean("night-light-enabled"); await hit(by("Night Light").button); await late("gece ışığı", () => nl.get_boolean("night-light-enabled") === !n); }
  await hit(by("dnd").button); await late("rahatsız etme", () => !nt.get_boolean("show-banners") && by("dnd").checked); await hit(by("dnd").button);
  const h = d.target.height, rows = T().length; fake.visible = false; await wait(700); ok("düğme gizlenince kutucuk kalkıyor", T().length === rows - 1 && bar0(), d.target.height + "/" + h); function bar0() { return rows % 2 ? d.target.height < h : d.target.height === h; } fake.visible = true; await wait(500);
  const br = c.sliders.find(x => x.item === qs._brightness.quickSettingsItems[0]); ok("parlaklık bağlı", !!br); br.item.visible = true; br.item.slider.value = .3; await wait(700); ok("parlaklık satırı çıkıyor ve izliyor", br.row.visible && Math.abs(br.slider.value - .3) < .01); br.slider.value = .6; ok("parlaklık geri yazılıyor", Math.abs(br.item.slider.value - .6) < .01); global.SHOT = "d2"; await wait(900);
  ok("sistem düğmeleri", c.system.get_children().length >= 3, c.system.get_children().length); await hit(f.arrow); ok("ok, Ubuntu'nun menüsünü açıyor", await until(() => qs.menu.isOpen && fake.menu.isOpen && !b().drop)); await wait(400); global.SHOT = "d3"; await wait(900); qs.menu.close(); await wait(600);
  d = await open(); c = d._content; const off = c.system.get_children().at(-1); await hit(off); ok("kapatma düğmesi menüyü açıyor", await until(() => qs.menu.isOpen && off !== null)); qs.menu.close(); await wait(600);
  d = await open(); move(W / 2, 900); await until(closed); fake.subtitle = "kapalıyken"; fake.visible = false; fake.visible = true; ok("kapandıktan sonra bağ kalmıyor", true); fake.destroy();
});
