#!/usr/bin/env bash
# Lid closed. With an external screen on: park workspace 1 on the main Dell and
# turn the laptop panel off (output-disable evacuates workspaces; dpms-off would
# not). With no external screen: do nothing, logind suspends.
set -euo pipefail

PANEL="eDP-1"
MAIN="Dell Inc. DELL U2715H GH85D7CN014S"

# Count enabled outputs other than the panel. The JSON shape is taken from
# `umbriel outputs --json`; fall back to the plain listing if it changes.
externals=$(umbriel outputs --json 2>/dev/null \
  | jq -r --arg p "$PANEL" '[.[] | select((.name // .connector) != $p and ((.enabled // true) == true))] | length' 2>/dev/null) \
  || externals=$(umbriel outputs 2>/dev/null | grep -vc "$PANEL" || true)
[ "${externals:-0}" -gt 0 ] 2>/dev/null || exit 0

umbriel msg workspace-move-to-output "$MAIN" 1 || umbriel msg workspace-move-to-output current 1 || true
umbriel msg output-disable "$PANEL"
