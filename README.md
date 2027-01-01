# Damla

*[Türkçe](README.tr.md)*

Damla ("drop" in Turkish) is a GNOME Shell extension that adds liquid-glass drops to the Ubuntu desktop. Previews, controls and screenshots flow out of the dock, the top bar and the screen edge, and windows placed side by side join with a strip of glass. Ubuntu's own layout stays as it is.

![Joining windows with glass and switching layouts](docs/duzenler.gif)

## What it does

| | |
|---|---|
| ![Window previews above the dock](docs/en/dock.png) | **Dock.** Hover an app to see its windows, minimized ones included. Drag a file onto a preview and that window comes to you. While dragging, hover a folder to open it and keep going deeper. |
| ![Quick settings in a glass drop](docs/en/durum.png) | **Status.** Sound, brightness, Wi-Fi, Bluetooth, power mode and battery. The Wi-Fi, Bluetooth and power lists open inside the same drop. |
| ![Clock and music](docs/en/saat.png) | **Clock.** Time, date and controls for the music that is playing. |
| ![Screenshot shelf](docs/en/raf.png) | **Screenshot shelf.** Recent screenshots at the left edge. Drag them into any app, copy or delete them, or search for text inside them. |
| ![Settings](docs/en/ayarlar.png) | **Settings.** Open the status drop and click *Damla settings* at the bottom. Changes apply right away. |

**Joined windows.** Drag one window next to another and pause; they join with glass. Joined windows move, minimize and come forward together. Drag the glass to resize both sides. Hover it for layouts, and for the scissors that separate the windows.

**Window groups.** The bookmark button on the glass saves joined windows under a name. Groups are listed in the status drop; click one and its closed apps start, every window returns to its place and they join again. Files reopens the same folder. Other apps decide for themselves which document to open.

**Drag by the whole title bar.** Some apps fill their title bar with buttons and a search box, leaving little room to grab. With Damla you can press and drag anywhere on it, and a plain click still reaches the button. Text fields and browser tabs keep their own dragging. This works on X11; you can turn it off in the settings.

## Requirements

- Ubuntu 24.04 (GNOME 46)
- An **X11** session: pick *Ubuntu on Xorg* from the gear on the login screen. Wayland has not been tested, and dragging files out of the shelf and into folders does not work there.
- The dock at the **bottom** for window previews: *Settings → Ubuntu Desktop → Dock → Position on screen*. Ubuntu's default is the left side, where the previews do not open.
- Optional, for searching text in screenshots: `sudo apt install tesseract-ocr`

## Install

```bash
git clone https://github.com/fserdeniz/damla.git
cd damla
./damla-kur.sh
```

Then press `Alt+F2`, type `r` and press `Enter`. No `sudo` is needed; everything goes into your home folder. If Tesseract is installed, the script also downloads the Turkish recognition data from Ubuntu's package archive.

To remove it: `./damla-kur.sh --remove`

## Good to know

- The interface is in English and Turkish. It follows your system language, and you can change it under *Damla settings → General → Language*. To add a language, copy [`lang/en.js`](damla@liquidubuntu/lang/en.js), translate it and list it in [`i18n.js`](damla@liquidubuntu/i18n.js).
- Screenshot text is read on your computer and never sent anywhere. It is cached in `~/.cache/damla/metin.json`, readable only by you. Turning the option off deletes it.
- Damla has been used on one machine and tested in a virtual display. Multi-monitor setups need more testing.
- Damla uses private parts of GNOME Shell and Ubuntu Dock, so other GNOME versions may break it.

## Tests

The scripts in [`test/`](test/) start a separate GNOME session on an invisible display and drive it with a virtual mouse. They need `xvfb` and `ffmpeg`. Set `DAMLA_SADE=1` to use a clean Ubuntu setup; otherwise your own desktop settings are copied in.

```bash
DAMLA_SADE=1 test/ayar.sh      # settings
DAMLA_SADE=1 test/birlik.sh    # joined windows and layouts
DAMLA_SADE=1 test/grup.sh      # saving and opening window groups
DAMLA_SADE=1 test/baslik.sh    # dragging by the title bar
DAMLA_SADE=1 test/dil.sh       # English interface and switching languages
```

The test session still talks to the real system bus. Do not write tests that click the real Wi-Fi, Bluetooth or power controls.

## Credits

Inspired by [MorphGlass](https://morphglass.app/) for macOS. Damla is an independent project, shares no code with it and is not affiliated with it.

The pictures show real applications with made-up content. The wallpaper (*Northan lights* by mizuno) and the photos in them (by orbitelambda, Tibor Mokanszki and amaral) come from Ubuntu 24.04's wallpaper collection, licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## License

[GPL-2.0-or-later](LICENSE)
