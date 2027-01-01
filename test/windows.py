"""Test pencereleri: windows.py UYGULAMA_KİMLİĞİ ADET. Sürüklenebilir ve bırakılanı stdout'a yazar."""
import os
import sys
import gi
gi.require_version("Gtk", "4.0"); gi.require_version("Adw", "1")
from gi.repository import Adw, Gdk, Gio, GObject, Gtk

app_id, count = sys.argv[1], int(sys.argv[2])
NAMES = ["Belgeler", "İndirilenler", "Resimler", "Müzik", "Projeler", "Videolar"]
if os.environ.get("DAMLA_DIL") == "en":
    NAMES = ["Documents", "Downloads", "Pictures", "Music", "Projects", "Videos"]
SIZES = [(900, 560), (760, 560), (980, 540), (560, 640), (420, 520), (1100, 640)]

def activate(app):
    css = Gtk.CssProvider()
    css.load_from_string("".join(
        f".c{i}{{background:linear-gradient(135deg,hsl({i*57+200},70%,45%),hsl({i*57+250},70%,30%));}}" for i in range(12)))
    for i in range(count):
        name = NAMES[i % 6] + ("" if i < 6 else f" {i}")
        w = Adw.ApplicationWindow(application=app, title=name)
        w.set_default_size(*SIZES[i % 6])
        label = Gtk.Label(label=name, vexpand=True, hexpand=True, css_classes=[f"c{i}", "title-1"])
        source = Gtk.DragSource()
        source.connect("prepare", lambda *_: Gdk.ContentProvider.new_for_value("deneme.txt"))
        source.connect("drag-begin", lambda *_: print("DRAG", flush=True))
        label.add_controller(source)
        target = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.COPY)
        target.connect("drop", lambda _t, v, *_a, n=name: print(f"DROP {n}: {v}", flush=True) or True)
        label.add_controller(target)
        files = Gtk.DropTarget.new(Gdk.FileList, Gdk.DragAction.COPY)
        files.connect("drop", lambda _t, v, *_a, n=name: print(f"DOSYA {n}: {[f.get_path() for f in v.get_files()]}", flush=True) or True)
        label.add_controller(files)
        box = Gtk.Box(orientation=1); box.append(Adw.HeaderBar()); box.append(label)
        w.set_content(box); w.present()
        Gtk.StyleContext.add_provider_for_display(w.get_display(), css, 800)
        if count > 2 and i == 1:
            w.minimize()

app = Adw.Application(application_id=app_id, flags=Gio.ApplicationFlags.NON_UNIQUE)
app.connect("activate", activate)
app.run([])
