// Senaryoların ortak yardımcıları (Shell.Eval içinde çalışır)
const {Clutter, GLib} = imports.gi;
const ext = () => Main.extensionManager.lookup("damla@liquidubuntu").stateObj;
const vp = global.vp ??= Clutter.get_default_backend().get_default_seat().create_virtual_device(0);
const wait = ms => new Promise(r => GLib.timeout_add(0, ms, () => (r(), false)));
const now = () => GLib.get_monotonic_time();
const move = (x, y) => vp.notify_absolute_motion(now(), x, y);
const button = (down, b = 1) => vp.notify_button(now(), b, down ? 1 : 0);
const click = async (b = 1) => { button(true, b); await wait(40); button(false, b); };
const path = async (x, y, n = 12) => { const [a, b] = global.get_pointer(); for (let i = 1; i <= n; i++) { move(a + (x - a) * i / n, b + (y - b) * i / n); await wait(16); } };
const icon = n => [...ext()._icons.keys()].find(i => i.app.get_name() === n);
const center = i => { const [x, y] = i.get_transformed_position(), [w, h] = i.get_transformed_size(); return [x + w / 2, y + h / 2]; };
const over = i => move(...center(i));
const mid = t => [t.x + t.width / 2, t.y + t.height / 2];
const win = (app, t) => global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === t && imports.gi.Shell.WindowTracker.get_default().get_window_app(w)?.get_name() === app);
const until = async (f, ms = 3000) => { for (let t = 0; t < ms; t += 50) { if (f()) return true; await wait(50); } return !!f(); };
const title = () => global.display.focus_window?.get_title();
// Laboratuvarda ekran kartı olmadığından kabuk canlandırmaları kapatır; hareket de sınansın diye açılır
const anim = imports.gi.St.Settings.get(); for (let i = 0; i < 5 && !anim.enable_animations; i++) anim.uninhibit_animations();
const R = global.R = [];
const ok = (n, c, i = "") => R.push((c ? "GEÇTİ " : "KALDI ") + n + (c ? "" : " [" + i + "]"));
const run = f => { f().catch(e => R.push("KALDI hata: " + e + e.stack)).finally(() => R.push("BİTTİ")); };
