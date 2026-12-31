import QtQuick
import org.kde.kwin
import "../code/workspaces.js" as W

Item {
    id: root

    // Lid, dock and hotplug events come in bursts; let KWin settle first.
    Timer {
        id: screensTimer
        interval: 500
        repeat: false
        onTriggered: W.apply(Workspace, "screens changed")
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
    }

    Component.onCompleted: {
        W.init(print);
        var list = Workspace.stackingOrder;
        for (var i = 0; i < list.length; i++) W.watch(Workspace, list[i]);
        startTimer.start();
        W.log("loaded; " + Workspace.screens.length + " screen(s), " + Workspace.desktops.length + " desktops");
    }
}
