# Animated wallhaven-framework

`../wallhaven-framework-animated.mp4` is a 12 s, 3840x2160, 24 fps seamless loop made
from `../wallhaven-framework.jpg` (2026-12-09): the clouds drift, mist breathes over
the valley and the Framework gear turns 60 degrees per loop (it has six teeth, so the
loop closes). Omarchy plays it with:

```bash
cp ~/.dariobf/wallpapers/wallhaven-framework-animated.mp4 ~/.config/omarchy/backgrounds/catppuccin/
omarchy theme bg set ~/.config/omarchy/backgrounds/catppuccin/wallhaven-framework-animated.mp4
```

Regenerate it (needs python numpy + pillow and ffmpeg with libx264; ~3 min on 12 cores):

```bash
work=$(mktemp -d)
python3 prep.py ../wallhaven-framework.jpg "$work"
cp render.py "$work" && cd "$work" && python3 render.py full out.mp4
```

Knobs in `render.py`: `D` (cloud drift px per loop), the fog `band` and its `0.26`
strength, `T` (loop length) and the `-crf` encoder quality. The video is 4K although
the monitors are 1440p; a 1440p render would roughly halve the ~500 MB of decode buffers
`owe-render` keeps in RAM.
