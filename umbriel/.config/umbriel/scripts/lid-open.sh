#!/usr/bin/env bash
# Lid opened: turn the laptop panel on and bring workspace 1 back to it.
set -euo pipefail

PANEL="eDP-1"

umbriel msg output-enable "$PANEL"
sleep 1
umbriel msg workspace-return-home 1 || true
