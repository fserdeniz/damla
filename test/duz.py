"""Başlık çubuğunu sistemin çizdiği pencere (VS Code gibi uygulamaların çerçevesi)."""
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk

GLib.set_prgname("duz")
w = Gtk.Window(title="Düz pencere")
w.set_default_size(600, 350)
w.add(Gtk.TextView())
w.connect("destroy", Gtk.main_quit)
w.show_all()
Gtk.main()
