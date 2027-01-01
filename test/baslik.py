"""Başlığı düğmelerle dolu pencere: baslik.py UYGULAMA_KİMLİĞİ. Aldığı tıklamaları stdout'a yazar."""
import sys
import time
import gi
gi.require_version("Gtk", "4.0"); gi.require_version("Adw", "1")
from gi.repository import Adw, Gdk, Gio, GLib, Gtk

def say(text):
    print(text, flush=True)

def activate(app):
    w = Adw.ApplicationWindow(application=app, title=sys.argv[1].split(".")[-1])
    w.set_default_size(900, 500)
    row = Gtk.Box(spacing=0, hexpand=True)
    for name in ("sol", "orta"):
        b = Gtk.Button(label=name, hexpand=True, vexpand=True, width_request=170)
        b.connect("clicked", lambda _b, n=name: say("TIK " + n)); row.append(b)
    row.append(Gtk.Entry(text="seçilecek uzun bir yazı", width_request=170, hexpand=True))
    tab = Gtk.Label(label="sekme", width_request=120, hexpand=True, vexpand=True)
    source = Gtk.DragSource(); source.connect("prepare", lambda *_: Gdk.ContentProvider.new_for_value("sekme"))
    source.connect("drag-begin", lambda *_: say("SEKME")); tab.add_controller(source); row.append(tab)
    # Gtk.HeaderBar düğmelerin üstünden de taşınır; burada yalnızca "boş" alan taşınabilir (VS Code gibi)
    bar = Gtk.Box(height_request=40, vexpand=False, css_classes=["toolbar"])
    bar.append(Gtk.WindowHandle(child=Gtk.Label(label="boş", width_request=60))); bar.append(row)
    page = Gtk.Label(label="içerik", hexpand=True, vexpand=True)
    box = Gtk.Box(orientation=1); box.append(bar); box.append(page); w.set_content(box); w.present()
    if sys.argv[1].endswith("Yavas"):       # her basışta donan uygulama
        slow = Gtk.GestureClick(propagation_phase=Gtk.PropagationPhase.CAPTURE)
        slow.connect("pressed", lambda *_: time.sleep(.25)); w.add_controller(slow)
    w.connect("close-request", lambda *_: say("KAPANDI") or False)

GLib.set_prgname(sys.argv[1])      # pencerenin WM_CLASS değeri
app = Adw.Application(application_id=sys.argv[1], flags=Gio.ApplicationFlags.NON_UNIQUE)
app.connect("activate", activate)
app.run([])
