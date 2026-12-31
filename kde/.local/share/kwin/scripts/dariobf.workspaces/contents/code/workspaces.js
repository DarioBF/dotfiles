// Per-display workspaces for KWin with per-output virtual desktops enabled
// (Plasma 6.7+, "Switch desktops independently for each screen").
//
// KWin gives every screen the same six desktops. This script gives each desktop
// one owner screen, chosen from the screens that are on right now, the way the
// old Hyprland clamshell.sh did:
//
//   lid closed, docked   1 2 3 -> main     4 5 -> secondary   6 -> mini
//   lid open, docked     1 -> laptop   2 3 -> main   4 5 -> secondary   6 -> mini
//   laptop only          1-6 -> laptop
//
// A missing display falls back: mini -> secondary -> main -> laptop. Then it
// keeps three things true: a screen only ever shows a desktop it owns (a switch
// to another desktop is redirected to that desktop's owner), a window lives on
// the screen that owns its desktop, and a window the user puts on a desktop or
// a screen ends up where they can see it. Screens are matched by EDID serial,
// so dock ports don't matter.
//
// KWin facts this works around (Plasma 6.8): sendClientToScreen() adds the
// target's current desktop to the window instead of replacing it; activating a
// window switches the *active* screen to the window's desktop, not the window's
// screen; the active screen cannot be set from a script; when an output goes
// away its windows land on some other output keeping their desktop.

var MAIN_SERIAL = "GH85D7CN014S";       // Dell U2715H on the right
var SECONDARY_SERIAL = "GH85D74E1U4S";  // Dell U2715H on the left
var MINI_SERIALS = ["L56051794302"];    // DRS Defense Solutions TYPE-C portable
var MINI_MODELS = ["RTK HDMI"];         // the same portable over HDMI
var LAPTOP_NAME = /^(eDP|LVDS|DSI)-/;

var DEBUG = false;
var guard = false;
var emit = null;
var wake = null;       // starts the settle timer (set by main.qml)
var lastOutput = {};   // window internalId -> name of the output it was last seen on

function init(printFn, wakeFn) {
    emit = printFn;
    wake = wakeFn;
}

function log() {
    if (emit) emit("dariobf.workspaces: " + Array.prototype.join.call(arguments, " "));
}

function debug() {
    if (DEBUG) log.apply(null, arguments);
}

function same(a, b) {
    return !!a && !!b && a.name === b.name;
}

function nums(desktops) {
    return (desktops || []).map(function (d) { return d.x11DesktopNumber; }).join("/");
}

function title(w) {
    return "'" + (w.caption || "").substring(0, 30) + "'";
}

function isMini(screen) {
    if (MINI_SERIALS.indexOf(screen.serialNumber) >= 0) return true;
    var model = screen.model || "";
    return MINI_MODELS.some(function (m) { return model.indexOf(m) >= 0; });
}

// Which screen owns each desktop number, given the screens that are on now.
function plan(ws) {
    var screens = ws.screens;
    var laptop = null, main = null, secondary = null, mini = null, externals = [];
    for (var i = 0; i < screens.length; i++) {
        var s = screens[i];
        if (LAPTOP_NAME.test(s.name)) { laptop = s; continue; }
        externals.push(s);
        if (s.serialNumber === MAIN_SERIAL) main = s;
        else if (s.serialNumber === SECONDARY_SERIAL) secondary = s;
        else if (isMini(s)) mini = s;
    }
    // Any external counts as docked, a projector included.
    if (!main) main = laptop || externals[0] || null;
    if (!secondary) secondary = main;
    if (!mini) mini = secondary;
    var first = laptop || main;

    var targets = {};
    var desktops = ws.desktops;
    for (var j = 0; j < desktops.length; j++) {
        var n = desktops[j].x11DesktopNumber;
        targets[n] = n === 1 ? first : n <= 3 ? main : n <= 5 ? secondary : n === 6 ? mini : main;
    }
    return {
        targets: targets,
        desktops: desktops,
        summary: "laptop " + (laptop ? "on" : "off") + ", " + externals.length + " external" + (externals.length === 1 ? "" : "s")
            + ", main " + (main ? main.name : "none") + ", secondary " + (secondary ? secondary.name : "none") + ", mini " + (mini ? mini.name : "none")
    };
}

function owner(p, desktop) {
    return desktop ? p.targets[desktop.x11DesktopNumber] || null : null;
}

// Desktops a screen owns, lowest first; the first one is its home.
function owned(p, screen) {
    var list = [];
    for (var i = 0; i < p.desktops.length; i++) {
        if (same(owner(p, p.desktops[i]), screen)) list.push(p.desktops[i]);
    }
    list.sort(function (a, b) { return a.x11DesktopNumber - b.x11DesktopNumber; });
    return list;
}

function has(list, desktop) {
    return !!desktop && list.some(function (d) { return d.x11DesktopNumber === desktop.x11DesktopNumber; });
}

function movable(w) {
    return !!w && !w.specialWindow && !w.onAllDesktops && !!w.desktops && w.desktops.length >= 1 && !!w.output;
}

// The desktop a window belongs to. KWin can leave a window on two desktops
// after a cross-screen move (its own plus the target's current one); the one
// shown on the window's screen is the one the user sees it on, else the lowest.
function desktopOf(ws, w) {
    if (w.desktops.length === 1) return w.desktops[0];
    var shown = ws.currentDesktopForScreen(w.output);
    if (has(w.desktops, shown)) return shown;
    var list = w.desktops.slice();
    list.sort(function (a, b) { return a.x11DesktopNumber - b.x11DesktopNumber; });
    return list[0];
}

function setDesktops(w, desktop) {
    if (w.desktops.length === 1 && w.desktops[0].x11DesktopNumber === desktop.x11DesktopNumber) return;
    var was = guard;
    guard = true;
    try { w.desktops = [desktop]; } finally { guard = was; }
}

// Keep a window on exactly this desktop, now and after KWin's deferred fix-ups.
function pin(w, desktop) {
    setDesktops(w, desktop);
    Qt.callLater(function () { if (w && w.desktops) setDesktops(w, desktop); });
}

// Put a window on a screen, on the given desktop only, and when follow is set
// give it focus once it is there.
//
// sendClientToScreen() shrinks the window to the new screen first, and on
// Wayland that waits for the app to acknowledge the size; a tiler (Krohnkite)
// re-lays the window out on the old screen in the meantime and the move is
// lost. Moving the frame at its current size, centred on the new screen, needs
// no acknowledgement: the output changes at once and the tiler then fits it in.
// The move is still checked from a timer and repeated if it did not stick.
var pending = [];   // { w, desktop, screen, follow, tries }

function place(ws, w, desktop, screen, follow) {
    lastOutput[w.internalId] = screen.name;
    var m = null;
    for (var i = 0; i < pending.length; i++) {
        if (pending[i].w.internalId === w.internalId) { m = pending[i]; break; }
    }
    if (!m) { m = { w: w }; pending.push(m); }
    m.desktop = desktop; m.screen = screen; m.follow = !!follow; m.tries = 0;
    nudge(ws, w, screen);
    pin(w, desktop);
    if (settle(ws) && wake) wake();
}

function nudge(ws, w, screen) {
    if (same(w.output, screen)) return;
    var was = guard;
    guard = true;
    try {
        var area = ws.clientArea(KWin.PlacementArea, screen, ws.currentDesktopForScreen(screen));
        var g = w.frameGeometry;
        w.frameGeometry = Qt.rect(area.x + (area.width - g.width) / 2, area.y + (area.height - g.height) / 2, g.width, g.height);
    } catch (e) {
        log("cannot move " + title(w) + " to " + screen.name + ": " + e);
    } finally {
        guard = was;
    }
}

// Shrink a window into its screen's area if nothing (a tiler) has done so.
function fit(ws, w) {
    var area = ws.clientArea(KWin.PlacementArea, w.output, ws.currentDesktopForScreen(w.output));
    var g = w.frameGeometry;
    if (g.width <= area.width && g.height <= area.height && g.x >= area.x && g.y >= area.y
        && g.x + g.width <= area.x + area.width && g.y + g.height <= area.y + area.height) return;
    var width = Math.min(g.width, area.width), height = Math.min(g.height, area.height);
    var was = guard;
    guard = true;
    try {
        w.frameGeometry = Qt.rect(area.x + Math.floor((area.width - width) / 2), area.y + Math.floor((area.height - height) / 2), width, height);
    } finally {
        guard = was;
    }
}

// Runs right after a move and then from a timer while moves are pending.
// Returns true while something is still pending.
function settle(ws) {
    var keep = [];
    for (var i = 0; i < pending.length; i++) {
        var m = pending[i];
        var w = m.w;
        if (!w || !w.output || !w.desktops) continue;
        if (!ws.screens.some(function (s) { return s.name === m.screen.name; })) continue;
        if (same(w.output, m.screen)) {
            setDesktops(w, m.desktop);
            if (m.tries > 0 || m.landed) fit(ws, w);
            if (!m.landed) {
                m.landed = true;
                if (m.tries) debug("settled " + title(w) + " on " + m.screen.name + " after " + m.tries + " retr" + (m.tries === 1 ? "y" : "ies"));
                if (m.follow) show(ws, m.screen, m.desktop, w);
                keep.push(m);  // one more round to fit it once the tiler has had its say
            }
            continue;
        }
        if (++m.tries > 8) { log("gave up moving " + title(w) + " to " + m.screen.name); continue; }
        nudge(ws, w, m.screen);
        setDesktops(w, m.desktop);
        keep.push(m);
    }
    pending = keep;
    return pending.length > 0;
}

// Show a desktop on a screen without touching focus.
function reveal(ws, screen, desktop) {
    if (ws.currentDesktopForScreen(screen).x11DesktopNumber === desktop.x11DesktopNumber) return;
    var was = guard;
    guard = true;
    try { ws.setCurrentDesktopForScreen(desktop, screen); } finally { guard = was; }
}

// Show a desktop on a screen and give focus to a window there. Activating a
// window switches the active screen, so only do it when the window's screen
// already shows its desktop and nothing else can go wrong.
function show(ws, screen, desktop, preferred) {
    var was = guard;
    guard = true;
    try {
        if (ws.currentDesktopForScreen(screen).x11DesktopNumber !== desktop.x11DesktopNumber) {
            ws.setCurrentDesktopForScreen(desktop, screen);
        }
        var w = preferred && same(preferred.output, screen) && has(preferred.desktops, desktop) ? preferred : topmost(ws, screen, desktop);
        if (w) {
            ws.activeWindow = w;
            // KWin may have switched the previously active screen to this desktop.
            undoStray(ws, screen);
            return true;
        }
        debug("nothing to focus on " + screen.name + " desktop " + desktop.x11DesktopNumber);
        return false;
    } finally {
        guard = was;
    }
}

// After an activation, put back any screen that KWin switched to a desktop it
// does not own.
function undoStray(ws, except) {
    var p = plan(ws);
    for (var i = 0; i < ws.screens.length; i++) {
        var s = ws.screens[i];
        if (same(s, except)) continue;
        var mine = owned(p, s);
        var cur = ws.currentDesktopForScreen(s);
        if (mine.length && !has(mine, cur)) {
            ws.setCurrentDesktopForScreen(mine[0], s);
            debug("undo stray switch of " + s.name + " to desktop " + cur.x11DesktopNumber);
        }
    }
}

function topmost(ws, screen, desktop) {
    var list = ws.stackingOrder;
    for (var i = list.length - 1; i >= 0; i--) {
        var w = list[i];
        if (!w || w.specialWindow || w.minimized || !same(w.output, screen)) continue;
        if (!w.onAllDesktops && !has(w.desktops, desktop)) continue;
        return w;
    }
    return null;
}

// Make every screen show one of its desktops and every window sit on its owner.
// A screen that receives a window shows that window's desktop, so nothing the
// user had in front of them vanishes when a screen goes away.
function apply(ws, reason) {
    if (guard) return;
    guard = true;
    try {
        var p = plan(ws);
        var active = ws.activeWindow;
        var wanted = {};  // screen name -> desktop to show
        var moved = 0;
        var list = ws.stackingOrder;
        for (var j = 0; j < list.length; j++) {
            var w = list[j];
            if (!movable(w)) continue;
            var desktop = desktopOf(ws, w);
            var target = owner(p, desktop);
            if (!target) continue;
            if (!same(target, w.output)) {
                debug("move " + title(w) + " desktop " + nums(w.desktops) + " from " + w.output.name + " to " + target.name);
                var isActive = !!active && active.internalId === w.internalId;
                place(ws, w, desktop, target, isActive);
                moved++;
                if (!wanted[target.name] || isActive) wanted[target.name] = desktop;
            } else if (w.desktops.length > 1) {
                pin(w, desktop);
            }
            lastOutput[w.internalId] = target.name;
        }
        var switched = 0;
        for (var i = 0; i < ws.screens.length; i++) {
            var s = ws.screens[i];
            var mine = owned(p, s);
            if (!mine.length) continue;
            var cur = ws.currentDesktopForScreen(s);
            var next = wanted[s.name] || (has(mine, cur) ? null : mine[0]);
            if (next && (!cur || cur.x11DesktopNumber !== next.x11DesktopNumber)) {
                ws.setCurrentDesktopForScreen(next, s);
                switched++;
            }
        }
        log("apply (" + reason + "): " + p.summary + "; switched " + switched + " screen(s), moved " + moved + " window(s)");
    } finally {
        guard = false;
    }
}

// A screen was switched to a desktop: if it isn't the owner, undo it there and
// show the desktop on its owner instead, taking focus along when there is a
// window to focus.
function onDesktopChanged(ws, previous, current, output) {
    if (guard || !output || !current) return;
    var p = plan(ws);
    var mine = owned(p, output);
    if (!mine.length || has(mine, current)) return;
    guard = true;
    try {
        var back = previous && has(mine, previous) ? previous : mine[0];
        ws.setCurrentDesktopForScreen(back, output);
    } finally {
        guard = false;
    }
    var target = owner(p, current);
    log("redirect desktop " + current.x11DesktopNumber + " from " + output.name + " to " + (target ? target.name : "nobody"));
    if (target) show(ws, target, current, null);
}

// A window's desktops changed (Meta+Shift+N, a window rule, an app remembering
// its desktop, or KWin itself after a screen move): put it on the owner screen
// and, if it was the active window, follow it there.
function onWindowDesktopsChanged(ws, w) {
    if (guard || !movable(w)) return;
    var p = plan(ws);
    var desktop = desktopOf(ws, w);
    var target = owner(p, desktop);
    if (!target) return;
    var active = ws.activeWindow && ws.activeWindow.internalId === w.internalId;
    debug("desktops of " + title(w) + " -> " + nums(w.desktops) + " on " + w.output.name + ", owner " + target.name + (active ? ", active" : ""));
    var moved = !same(w.output, target);
    if (moved) place(ws, w, desktop, target, active);
    else {
        if (w.desktops.length > 1) pin(w, desktop);
        if (active) show(ws, target, desktop, w);
    }
    if (moved) log("window " + title(w) + " to desktop " + desktop.x11DesktopNumber + " on " + target.name + (active ? ", followed" : ""));
}

// A window changed screen because its screen went away: KWin drops it on some
// other output keeping its desktop, so put it where that desktop lives. A move
// by the user (drag, Meta+Shift+arrows) is left alone: KWin itself gives the
// window the desktop shown on the screen it was moved to.
function onWindowOutputChanged(ws, w) {
    if (!w || !w.output) return;
    var from = lastOutput[w.internalId];
    lastOutput[w.internalId] = w.output.name;
    if (guard || !movable(w)) return;
    var stillThere = !from || ws.screens.some(function (s) { return s.name === from; });
    var p = plan(ws);
    var desktop = desktopOf(ws, w);
    debug("output of " + title(w) + " " + (from || "?") + " -> " + w.output.name + " desktops " + nums(w.desktops) + (stillThere ? "" : " (old screen gone)"));
    if (!stillThere) {
        var target = owner(p, desktop);
        if (target && !same(target, w.output)) {
            place(ws, w, desktop, target, !!ws.activeWindow && ws.activeWindow.internalId === w.internalId);
            reveal(ws, target, desktop);
            log("window " + title(w) + " rescued from " + from + " to desktop " + desktop.x11DesktopNumber + " on " + target.name);
        }
    }
}

var handlers = {};  // window internalId -> { w, desktops, output }

function watch(ws, w) {
    if (!w || w.specialWindow || handlers[w.internalId]) return;
    if (w.output) lastOutput[w.internalId] = w.output.name;
    var h = {
        w: w,
        desktops: function () { onWindowDesktopsChanged(ws, w); },
        output: function () { onWindowOutputChanged(ws, w); }
    };
    handlers[w.internalId] = h;
    w.desktopsChanged.connect(h.desktops);
    w.outputChanged.connect(h.output);
}

function unwatch(w) {
    if (!w) return;
    var h = handlers[w.internalId];
    if (h) {
        try { w.desktopsChanged.disconnect(h.desktops); w.outputChanged.disconnect(h.output); } catch (e) {}
        delete handlers[w.internalId];
    }
    delete lastOutput[w.internalId];
}

// On unload (a reload while testing), let go of every window so no handler of
// this instance keeps running next to the new one.
function unwatchAll() {
    for (var id in handlers) unwatch(handlers[id].w);
    pending = [];
}
