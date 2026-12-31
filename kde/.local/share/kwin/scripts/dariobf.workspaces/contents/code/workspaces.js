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
// the screen that owns its desktop, and a window moved to a desktop by the user
// follows it there. Screens are matched by EDID serial, so dock ports don't matter.

var MAIN_SERIAL = "GH85D7CN014S";       // Dell U2715H on the right
var SECONDARY_SERIAL = "GH85D74E1U4S";  // Dell U2715H on the left
var MINI_SERIALS = ["L56051794302"];    // DRS Defense Solutions TYPE-C portable
var MINI_MODELS = ["RTK HDMI"];         // the same portable over HDMI
var LAPTOP_NAME = /^(eDP|LVDS|DSI)-/;

var DEBUG = false;
var guard = false;
var emit = null;

function init(printFn) {
    emit = printFn;
}

function log() {
    if (emit) emit("dariobf.workspaces: " + Array.prototype.join.call(arguments, " "));
}

function same(a, b) {
    return !!a && !!b && a.name === b.name;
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
    return list.some(function (d) { return d.x11DesktopNumber === desktop.x11DesktopNumber; });
}

function movable(w) {
    return !!w && !w.specialWindow && !w.onAllDesktops && !!w.desktops && w.desktops.length >= 1 && !!w.output;
}

// A window's desktop for ownership purposes: its lowest one. KWin can leave a
// window on two desktops after a cross-screen move; the lowest is the one the
// user put it on.
function desktopOf(w) {
    var list = w.desktops.slice();
    list.sort(function (a, b) { return a.x11DesktopNumber - b.x11DesktopNumber; });
    return list[0];
}

// Put a window on the screen that owns its desktop. True when it was moved.
function relocate(ws, p, w) {
    if (!movable(w)) return false;
    var desktop = desktopOf(w);
    var target = owner(p, desktop);
    if (!target) return false;
    if (same(target, w.output)) {
        if (w.desktops.length > 1) pin(w, desktop);
        return false;
    }
    ws.sendClientToScreen(w, target);
    pin(w, desktop);
    return true;
}

// KWin also puts a moved window on the target's current desktop, sometimes a
// moment later; keep it on its own desktop only.
function pin(w, desktop) {
    var fix = function () {
        if (!w || !w.desktops) return;
        if (w.desktops.length !== 1 || w.desktops[0].x11DesktopNumber !== desktop.x11DesktopNumber) {
            guard = true;
            try { w.desktops = [desktop]; } finally { guard = false; }
        }
    };
    fix();
    Qt.callLater(fix);
}

// Focus a screen on a desktop: its topmost window there, or else the cursor.
function focus(ws, screen, desktop) {
    var list = ws.stackingOrder;
    for (var i = list.length - 1; i >= 0; i--) {
        var w = list[i];
        if (!w || w.specialWindow || w.minimized || !same(w.output, screen)) continue;
        if (!w.onAllDesktops && !has(w.desktops, desktop)) continue;
        ws.activeWindow = w;
        return;
    }
    // No window there: KWin scripting cannot move the cursor, so focus stays put.
    log("nothing to focus on " + screen.name + " desktop " + desktop.x11DesktopNumber);
}

// Make every screen show one of its desktops and every window sit on its owner.
function apply(ws, reason) {
    if (guard) return;
    guard = true;
    try {
        var p = plan(ws);
        var switched = 0, moved = 0;
        for (var i = 0; i < ws.screens.length; i++) {
            var s = ws.screens[i];
            var mine = owned(p, s);
            if (!mine.length) continue;
            var cur = ws.currentDesktopForScreen(s);
            if (!cur || !has(mine, cur)) {
                ws.setCurrentDesktopForScreen(mine[0], s);
                switched++;
            }
        }
        var list = ws.stackingOrder;
        for (var j = 0; j < list.length; j++) {
            if (relocate(ws, p, list[j])) moved++;
        }
        log("apply (" + reason + "): " + p.summary + "; switched " + switched + " screen(s), moved " + moved + " window(s)");
    } finally {
        guard = false;
    }
}

// A screen was switched to a desktop: if it isn't the owner, undo it there and
// show the desktop on its owner instead, taking focus along.
function onDesktopChanged(ws, previous, current, output) {
    if (guard || !output || !current) return;
    var p = plan(ws);
    var mine = owned(p, output);
    if (!mine.length || has(mine, current)) return;
    guard = true;
    try {
        var back = previous && has(mine, previous) ? previous : mine[0];
        ws.setCurrentDesktopForScreen(back, output);
        var target = owner(p, current);
        if (target) {
            ws.setCurrentDesktopForScreen(current, target);
            focus(ws, target, current);
        }
        log("redirect desktop " + current.x11DesktopNumber + " from " + output.name + " to " + (target ? target.name : "nobody"));
    } finally {
        guard = false;
    }
}

// A window's desktop changed (Meta+Shift+N, a window rule, an app remembering
// its desktop): put it on the owner screen and, if it was the active window,
// follow it there.
function onWindowDesktopsChanged(ws, w) {
    if (DEBUG && w) log("desktopsChanged '" + (w.caption || "").substring(0, 30) + "' -> " + (w.desktops || []).map(function (d) { return d.x11DesktopNumber; }).join("/") + " on " + (w.output ? w.output.name : "?") + (guard ? " (guarded)" : ""));
    if (guard || !movable(w)) return;
    var p = plan(ws);
    var desktop = desktopOf(w);
    var target = owner(p, desktop);
    if (!target) return;
    var active = ws.activeWindow && ws.activeWindow.internalId === w.internalId;
    guard = true;
    try {
        var moved = relocate(ws, p, w);
        // Activating a window makes its screen show its desktop, so only follow
        // once the window really sits on the owner; otherwise the wrong screen
        // would switch.
        if (active && same(w.output, target)) {
            ws.setCurrentDesktopForScreen(desktop, target);
            ws.activeWindow = w;
        }
        if (moved || active) {
            log("window '" + (w.caption || "").substring(0, 40) + "' to desktop " + desktop.x11DesktopNumber + " on " + target.name + (active ? ", followed" : ""));
        }
    } finally {
        guard = false;
    }
}

function watch(ws, w) {
    if (!w || w.specialWindow) return;
    w.desktopsChanged.connect(function () { onWindowDesktopsChanged(ws, w); });
}
