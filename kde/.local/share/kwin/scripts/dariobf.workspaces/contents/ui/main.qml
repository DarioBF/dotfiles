import QtQuick
import org.kde.kwin
import "../code/workspaces.js" as W

Item {
    id: root

    // Lid, dock and hotplug events come in bursts and KWin re-homes windows a
    // little after it announces the change; settle, then check twice.
    Timer {
        id: screensTimer
        interval: 500
        repeat: false
        onTriggered: { W.apply(Workspace, "screens changed"); secondPass.restart(); }
    }

    Timer {
        id: secondPass
        interval: 2000
        repeat: false
        onTriggered: W.apply(Workspace, "screens changed, second pass")
    }

    // Re-checks pending screen moves until they stick (see place() in the code).
    Timer {
        id: settleTimer
        interval: 250
        repeat: true
        running: false
        onTriggered: { if (!W.settle(Workspace)) stop(); }
    }

    Timer {
        id: startTimer
        interval: 1500
        repeat: false
        onTriggered: W.apply(Workspace, "startup")
    }

    Connections {
        target: Workspace
        function onScreensChanged() { screensTimer.restart(); }
        function onCurrentDesktopChanged(previous, current, output) { W.onDesktopChanged(Workspace, previous, current, output); }
        function onWindowAdded(window) {
            W.watch(Workspace, window);
            // Placement finishes after the signal; check the owner once it has.
            Qt.callLater(function () { W.onWindowDesktopsChanged(Workspace, window); });
        }
        function onWindowRemoved(window) { W.unwatch(window); }
    }

    Component.onDestruction: W.unwatchAll()

    Component.onCompleted: {
        W.init(print, function () { settleTimer.restart(); });
        var list = Workspace.stackingOrder;
        for (var i = 0; i < list.length; i++) W.watch(Workspace, list[i]);
        startTimer.start();
        W.log("loaded; " + Workspace.screens.length + " screen(s), " + Workspace.desktops.length + " desktops");
    }
}
