"""Sahte MPRIS oynatıcısı: aldığı komutları yazar."""
import sys
import dbus, dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
P = "org.mpris.MediaPlayer2.Player"
TRACKS = [("Uzun İnce Bir Yoldayım", "Âşık Veysel"), ("Kara Toprak", "Âşık Veysel"),
          ("Çok Uzun Bir Parça Adı ki Kartın Genişliğine Sığması Mümkün Değil", "Deneme Topluluğu")]

class Player(dbus.service.Object):
    def __init__(self):
        bus = dbus.SessionBus()
        self.name = dbus.service.BusName("org.mpris.MediaPlayer2.deneme", bus)
        super().__init__(bus, "/org/mpris/MediaPlayer2")
        self.i, self.status = 0, "Playing"

    def props(self, iface):
        if iface != P:
            return dbus.Dictionary({"Identity": "Deneme", "CanRaise": False, "CanQuit": False, "HasTrackList": False}, signature="sv")
        title, artist = TRACKS[self.i % 3]
        meta = {"xesam:title": title, "xesam:artist": dbus.Array([artist], signature="s")}
        if len(sys.argv) > 1:
            meta["mpris:artUrl"] = "file://" + sys.argv[1]
        return dbus.Dictionary({"PlaybackStatus": self.status, "Metadata": dbus.Dictionary(meta, signature="sv"),
                                "CanPlay": True, "CanPause": True, "CanGoNext": True, "CanGoPrevious": self.i > 0, "CanControl": True}, signature="sv")

    def act(self, name):
        print("MPRIS", name, flush=True)
        self.PropertiesChanged(P, self.props(P), [])

    @dbus.service.method(P)
    def PlayPause(self):
        self.status = "Paused" if self.status == "Playing" else "Playing"; self.act("PlayPause")
    @dbus.service.method(P)
    def Next(self):
        self.i += 1; self.act("Next")
    @dbus.service.method(P)
    def Previous(self):
        self.i -= 1; self.act("Previous")
    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="s", out_signature="a{sv}")
    def GetAll(self, iface):
        return self.props(iface)
    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="ss", out_signature="v")
    def Get(self, iface, name):
        return self.props(iface)[name]
    @dbus.service.signal(dbus.PROPERTIES_IFACE, signature="sa{sv}as")
    def PropertiesChanged(self, iface, changed, invalidated):
        pass

player = Player()
GLib.MainLoop().run()
