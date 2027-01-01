// Damla'nın görünmez yardımcısı (ayrı süreç, GTK 3).
//
// Kabuk, başka uygulamalara sürükleme başlatamaz ve onlardan gelen bırakmayı teslim alamaz.
// Bu süreç damlaların tam üstünde saydam pencereler açar: biri (raf) dosyayı gerçek bir GTK
// sürüklemesiyle verir, öbürü (klasörler) bırakılanı alıp kabuğa bildirir.
// Çizim yapmaz; bütün görünüm kabuktadır. Dosyalara da dokunmaz.
//
// Girdi (satır başına JSON): {cmd: 'show', x, y, width, height, cards: [{uri, x, y, width, height}]}
//                            {cmd: 'hide'}
//                            {cmd: 'catch', x, y, width, height, zones: [{x, y, width, height, uri}]}
//                            {cmd: 'uncatch'}          zones: uri'si null olan yer bırakmayı geri çevirir
// Çıktı (satır başına JSON): {event: 'ready' | 'move' | 'leave' | 'click' | 'scroll' | 'drag' | 'dragend', ...}
//                            {event: 'drop', uris, target, move}
// Bütün konumlar ekran pikselidir.
import Gdk from 'gi://Gdk?version=3.0';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=3.0';
import cairo from 'cairo';

const ICON = 180;   // sürüklenen küçük resmin en uzun kenarı (px)

Gtk.init(null);

const output = new GioUnix.OutputStream({fd: 1});
const send = message => output.write_all(`${JSON.stringify(message)}\n`, null);

function clearWindow(title) {
    const clear = new Gtk.Window({type: Gtk.WindowType.POPUP, app_paintable: true, title});
    clear.set_visual(clear.get_screen().get_rgba_visual());
    clear.connect('draw', (_w, cr) => {
        cr.setOperator(cairo.Operator.CLEAR);
        cr.paint();
        cr.$dispose();
        return true;
    });
    return clear;
}

const window = clearWindow('Damla raf');
window.add_events(Gdk.EventMask.BUTTON_PRESS_MASK | Gdk.EventMask.BUTTON_RELEASE_MASK |
    Gdk.EventMask.POINTER_MOTION_MASK | Gdk.EventMask.LEAVE_NOTIFY_MASK | Gdk.EventMask.SCROLL_MASK);

const targets = Gtk.TargetList.new([]);
targets.add_uri_targets(0);
const icons = new Map();
let cards = [], origin = {x: 0, y: 0}, pressed = null, dragged = null, wanted = false;

const scale = () => window.get_scale_factor();
const place = event => {
    const [, x, y] = event.get_coords();
    return {x: Math.round(x * scale() + origin.x), y: Math.round(y * scale() + origin.y)};
};
const cardAt = ({x, y}) => cards.find(c => x >= c.x && x < c.x + c.width && y >= c.y && y < c.y + c.height);

/// Sürüklerken pencere imlecin altında engel olmasın
function setInput(on) {
    const region = new cairo.Region();
    if (on)
        region.unionRectangle({x: 0, y: 0, width: 16384, height: 16384});
    window.get_window()?.input_shape_combine_region(region, 0, 0);
}

function loadIcon(uri) {
    if (icons.has(uri))
        return;
    icons.set(uri, null);
    Gio.File.new_for_uri(uri).read_async(GLib.PRIORITY_LOW, null, (file, result) => {
        try {
            const stream = file.read_finish(result);
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, ICON, ICON, true, null, (_s, r) => {
                try {
                    icons.set(uri, GdkPixbuf.Pixbuf.new_from_stream_finish(r));
                } catch {
                    icons.delete(uri);
                }
            });
        } catch {
            icons.delete(uri);
        }
    });
}

window.connect('motion-notify-event', (_w, event) => {
    const point = place(event);
    const [, state] = event.get_state();
    if (pressed?.card && !dragged && state & Gdk.ModifierType.BUTTON1_MASK &&
        window.drag_check_threshold(pressed.x, pressed.y, point.x, point.y)) {
        dragged = pressed.card;
        pressed = null;
        const [, x, y] = event.get_coords();
        setInput(false);
        window.drag_begin_with_coordinates(targets, Gdk.DragAction.COPY, 1, event, x, y);
    } else if (!dragged) {
        send({event: 'move', ...point});
    }
    return true;
});
window.connect('leave-notify-event', () => {
    if (!dragged)
        send({event: 'leave'});
    return true;
});
window.connect('button-press-event', (_w, event) => {
    const point = place(event);
    const [, button] = event.get_button();
    if (event.get_event_type() === Gdk.EventType.BUTTON_PRESS)
        pressed = {...point, button, card: button === 1 ? cardAt(point) : null};
    return true;
});
window.connect('button-release-event', (_w, event) => {
    const [, button] = event.get_button();
    if (pressed?.button === button && !dragged)
        send({event: 'click', button, ...place(event)});
    pressed = null;
    return true;
});
window.connect('scroll-event', (_w, event) => {
    const [ok, direction] = event.get_scroll_direction();
    if (ok && direction === Gdk.ScrollDirection.UP)
        send({event: 'scroll', by: -1});
    else if (ok && direction === Gdk.ScrollDirection.DOWN)
        send({event: 'scroll', by: 1});
    return true;
});
window.connect('drag-begin', (_w, context) => {
    const icon = icons.get(dragged.uri);
    if (icon)
        Gtk.drag_set_icon_pixbuf(context, icon, icon.get_width() / 2, icon.get_height() / 2);
    else
        Gtk.drag_set_icon_name(context, 'image-x-generic', 16, 16);
    send({event: 'drag', uri: dragged.uri});
});
window.connect('drag-data-get', (_w, _context, data) => data.set_uris([dragged.uri]));
window.connect('drag-end', () => {
    send({event: 'dragend'});
    dragged = null;
    setInput(true);
    if (!wanted)
        window.hide();
});

// ---- bırakılanı yakalama

const catcher = clearWindow('Damla klasör');
catcher.drag_dest_set(0, null, Gdk.DragAction.COPY | Gdk.DragAction.MOVE);
catcher.drag_dest_set_target_list(targets);
let zones = [], corner = {x: 0, y: 0}, dropping = null, catching = false;

const URI_LIST = 'text/uri-list';      // GJS, GdkAtom'u metin olarak verir ve alır
const zoneAt = (x, y) => {
    const gx = x * scale() + corner.x, gy = y * scale() + corner.y;
    return zones.find(z => gx >= z.x && gx < z.x + z.width && gy >= z.y && gy < z.y + z.height);
};
const offersFiles = context => context.list_targets().includes(URI_LIST);

/// Dosyalar'daki gibi: Ctrl basılıysa ya da kaynak taşımaya izin vermiyorsa kopyala
function actionFor(context) {
    const [, , , state] = catcher.get_window().get_device_position(context.get_device());
    const copy = state & Gdk.ModifierType.CONTROL_MASK || !(context.get_actions() & Gdk.DragAction.MOVE);
    return copy ? Gdk.DragAction.COPY : Gdk.DragAction.MOVE;
}

catcher.connect('drag-motion', (_w, context, x, y, time) => {
    const ok = zoneAt(x, y)?.uri && offersFiles(context);
    Gdk.drag_status(context, ok ? actionFor(context) : 0, time);
    return true;
});
catcher.connect('drag-drop', (_w, context, x, y, time) => {
    const zone = zoneAt(x, y);
    if (!zone?.uri || !offersFiles(context)) {
        Gtk.drag_finish(context, false, false, time);
        return true;
    }
    dropping = {target: zone.uri, move: actionFor(context) === Gdk.DragAction.MOVE};
    catcher.drag_get_data(context, URI_LIST, time);
    return true;
});
catcher.connect('drag-data-received', (_w, context, _x, _y, data, _info, time) => {
    const uris = data.get_uris() ?? [];
    // Dosyaları Dosyalar'ın servisi taşır; kaynak uygulama kendisi bir şey silmesin
    Gtk.drag_finish(context, uris.length > 0, false, time);
    if (dropping && uris.length)
        send({event: 'drop', uris, ...dropping});
    dropping = null;
    if (!catching)
        catcher.hide();
});

const commands = {
    catch({x, y, width, height, zones: list}) {
        catching = true;
        corner = {x, y};
        zones = list;
        const s = scale();
        catcher.move(Math.round(x / s), Math.round(y / s));
        catcher.resize(Math.max(1, Math.round(width / s)), Math.max(1, Math.round(height / s)));
        catcher.show();
        // Sütunların arasında ve dışında alttaki pencere imleci görsün
        const region = new cairo.Region();
        for (const z of zones) {
            region.unionRectangle({
                x: Math.round((z.x - x) / s), y: Math.round((z.y - y) / s),
                width: Math.round(z.width / s), height: Math.round(z.height / s),
            });
        }
        catcher.get_window().input_shape_combine_region(region, 0, 0);
    },
    uncatch() {
        catching = false;
        if (!dropping)
            catcher.hide();
    },
    show({x, y, width, height, cards: list}) {
        wanted = true;
        origin = {x, y};
        cards = list;
        for (const uri of icons.keys()) {
            if (!cards.some(c => c.uri === uri) && dragged?.uri !== uri)
                icons.delete(uri);
        }
        cards.forEach(c => loadIcon(c.uri));
        const s = scale();
        window.move(Math.round(x / s), Math.round(y / s));
        window.resize(Math.round(width / s), Math.round(height / s));
        window.show();
        if (!dragged)
            setInput(true);
        send({event: 'shown'});
    },
    hide() {
        wanted = false;
        // Sürükleme sürerken kaynak pencere kaybolursa sürükleme kesilir
        if (!dragged)
            window.hide();
    },
};

const loop = GLib.MainLoop.new(null, false);
const input = new Gio.DataInputStream({base_stream: new GioUnix.InputStream({fd: 0})});
function read() {
    input.read_line_async(GLib.PRIORITY_DEFAULT, null, (_s, result) => {
        let line = null;
        try {
            [line] = input.read_line_finish_utf8(result);
        } catch {}
        if (line === null) {
            loop.quit();    // kabuk kapandı ya da yardımcıyı bıraktı
            return;
        }
        read();     // komut hata verse de okumak sürsün
        const message = JSON.parse(line);
        commands[message.cmd]?.(message);
    });
}
read();
send({event: 'ready'});
loop.run();
