# Samy Studio brand

| Mark | Meaning | Accent |
|---|---|---|
| `samy/` | The Studio. A falcon and a fox interlock to form an S. | Mint `#68E2C3` |
| `falco/` | A Falco assistant. Falcon in an open ring, facing right. | Blue `#5BB0FF` |
| `fox/` | A Fox assistant. Fox in an open ring, facing left. | Orange `#FF9544` |

Shared colors: near black `#090B0F`, off white `#F3F4F6`. Wordmarks are Inter ExtraBold outlines with one accent letter.

- Use `*-dark` files on dark backgrounds and `*-light` files on light ones. Use the one-color emblems where color is not available.
- Keep clear space of at least one ring width. The minimum size is 24 px, or 16 px for a favicon.
- Do not stretch, rotate or recolor the marks. Do not use blue or orange for the Studio itself.
- The marks are original artwork.

## Rebuild

From the repository root, with Python (`fonttools brotli pillow numpy opencv-python`), `rsvg-convert`, `gcc` and `ffmpeg`:

```sh
python3 assets/brand/source/build-logos.py
python3 assets/brand/source/intro-assets.py /tmp/samy-intro
gcc -O3 -march=native -ffast-math -fopenmp assets/brand/source/intro.c -o /tmp/intro -lm
/tmp/intro /tmp/samy-intro | ffmpeg -y -f rawvideo -pix_fmt rgb24 -s 1920x1080 -r 60 -i - \
  -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset slow -crf 22 -tune film \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart assets/brand/samy/samy-intro.mp4
```
