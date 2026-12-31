## Welcome to my dotfiles

There are some things I need to clarify:

- I'm currently using [Omarchy](https://omarchy.org/), an Arch Linux based distro by [@dhh](https://x.com/dhh).
- Each folder is a [GNU Stow](https://www.gnu.org/software/stow/) package, layered on top of Omarchy's defaults. Link one into `$HOME` from this directory:
  - `stow umbriel`: Umbriel, the Noctalia compositor, tried on CachyOS from 2026-12-31 as a
    replacement for Hyprland. `~/.config/umbriel/config.toml` ports the monitors (matched by EDID
    identity), the keyboard, the Q-W-E-R-T-Y workspace keys and the daily bindings, and gives each
    workspace a home screen: 1 on the laptop panel, 2-3 main Dell, 4-5 secondary Dell, 6 the portable
    monitor. The lid is handled by `scripts/lid-close.sh` and `lid-open.sh`, run by Umbriel's
    `[events]`: with external screens they park workspace 1 on the main Dell and turn the panel off,
    then bring it back. Noctalia starts from `[general] autostart`. Install and pick the session in the
    login screen:

    ```bash
    sudo pacman -S --needed umbriel noctalia xdg-desktop-portal-umbriel brightnessctl playerctl
    umbriel config validate
    ```

    Inside the session `umbriel outputs` prints the exact monitor identities; fix the `[output."..."]`
    names if they differ. Docs: https://docs.noctalia.dev/umbriel/
  - `stow kde`: KDE Plasma 6 (CachyOS, since 2026-12-31). Holds the KWin script `dariobf.workspaces`,
    which gives every virtual desktop an owner screen the way the old Hyprland clamshell script did
    (1-3 main Dell, 4-5 secondary Dell, 6 the portable monitor; 1 moves to the laptop panel when its lid
    is open; a missing screen falls back mini -> secondary -> main -> laptop). It needs Plasma 6.7+ with
    "Switch desktops independently for each screen" on (`[Windows] PerOutputVirtualDesktops=true` in
    `~/.config/kwinrc`) and six desktops. Enable it once after stowing, then log out and in:

    ```bash
    kwriteconfig6 --file kwinrc --group Plugins --key dariobf.workspacesEnabled true
    ```

    Screens are matched by EDID serial (see the constants at the top of `contents/code/workspaces.js`).
    Switching the active screen to a desktop it does not own is redirected to the owner, and a window
    moved to a desktop (Meta+Shift+N) is sent to the owner screen and followed. When a screen goes away
    (lid closed, dock unplugged) its windows are moved to the screen that now owns their desktop, and
    that screen shows the desktop so nothing vanishes. Windows are moved by shifting their frame at its
    current size rather than with `sendClientToScreen()`, because the latter shrinks first and a tiler
    such as Krohnkite undoes the move while the app is still acknowledging the new size. It logs to the
    journal as `dariobf.workspaces:`; set `DEBUG = true` at the top of the code for the details.

    Reloading it in a running session (`qdbus6 org.kde.KWin /Scripting unloadScript dariobf.workspaces`
    then `start`) brings back the cached old copy: KWin keeps the compiled QML. To try a change without
    logging out, copy `contents/` to a fresh directory and load it with `loadDeclarativeScript`.
  - `stow desktop`: Hyprland settings from the Omarchy days (monitors, clamshell workspaces, keybindings,
    input, window rules). Kept as reference; not used on KDE.
  - `stow shell`: my bash aliases and functions.
- `omarchy/shell.json` is a copy of Omarchy's shell config (`~/.config/omarchy/shell.json`: bar layout, widgets, idle timers). Omarchy replaces that file on every save, which would break a symlink, so the `dotfiles-shell-json` systemd user units (in the `desktop` package) copy it here whenever it changes. Enable them once after `stow desktop`:

  ```bash
  systemctl --user daemon-reload
  systemctl --user enable --now dotfiles-shell-json.path
  ```

  To restore the bar on a new machine, install the bar plugins it uses, then copy the file back (the shell picks it up immediately):

  ```bash
  omarchy plugin add https://github.com/DarioBF/per-display-workspaces
  omarchy plugin add https://github.com/tymurbogach/omarchy-any-monitor
  omarchy plugin add https://github.com/ecylmz/omarchy-tunnel
  omarchy plugin add https://github.com/tmn73/omarchy-calendar
  cp ~/.dariobf/omarchy/shell.json ~/.config/omarchy/shell.json
  ```

- `firefox/` puts the Firefox UI (tabs, address bar, menus) in Omarchy's monospace font; web pages keep their own fonts. It isn't a Stow package because the profile folder has a random name, so link it into the profile, then restart Firefox:

  ```bash
  profile=$(ls -d ~/.config/mozilla/firefox/*.default-release)
  mkdir -p "$profile/chrome"
  ln -s ~/.dariobf/firefox/user.js "$profile/user.js"
  ln -s ~/.dariobf/firefox/chrome/userChrome.css "$profile/chrome/userChrome.css"
  ```

- `wallpapers/animated/` holds the animated wallpaper and how to restore or regenerate it; see its README.

Feel free to use it in your setup or ask me anything.
