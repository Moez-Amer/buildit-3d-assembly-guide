# Buildit logo and brand files

Ready-made logo files for anything outside the app: YouTube, slides, documents, social posts, video editors, printed
material. They are exact copies of the logo in the website header.

## Which file to use

| You need | File |
|---|---|
| The logo on a light background (white, kraft, photos with light areas) | `svg/buildit-logo.svg` or `png/buildit-logo-2000.png` |
| The logo on a dark background (black, dark photos, the end of a video) | `svg/buildit-logo-light.svg` or `png/buildit-logo-light-2000.png` |
| Just the mark (app icons, small spaces, a corner of a slide) | `svg/buildit-mark.svg`, `png/buildit-mark-1024.png`, `png/buildit-mark-512.png` |
| Just the mark on a dark background | `svg/buildit-mark-light.svg`, `png/buildit-mark-light-1024.png` |
| YouTube channel picture | `youtube/profile-picture-800.png` |
| YouTube channel banner | `youtube/banner-2560x1440.png` |
| YouTube video watermark | `youtube/watermark-150.png` |
| Link previews (Open Graph, LinkedIn, X, WhatsApp) | `social/link-preview-1200x630.png` |
| A square profile picture anywhere else | `social/avatar-1024.png` |

SVG files scale to any size and are best for print, slides and design tools. PNG files have a transparent background
(except the YouTube and social pictures, which carry the kraft background).

**On YouTube** (YouTube Studio → Customisation → Branding): picture = `profile-picture-800.png`, banner image =
`banner-2560x1440.png`, video watermark = `watermark-150.png`. YouTube shows only the middle 1546 × 423 px of the
banner on every device; the logo and the line under it sit inside that area.

## The logo

The mark is an allen key bent over a yellow disc. The name is "Buildit" in Archivo, weight 650, letter spacing −3.5%.
The lettering in the SVG files is drawn as shapes, so the files look right even where Archivo is not installed.

| Colour | Hex | Used for |
|---|---|---|
| Logo yellow | `#FFC400` | The disc. Only in the logo. |
| Ink | `#171512` | The key and the name on light backgrounds |
| Light | `#F3E7D3` | The key and the name on dark backgrounds |
| Kraft | `#E2C9A7` | The background of the website and of the YouTube and social pictures |

Headings next to the logo, like "Build it right the first time.", use Archivo 650 at 92% width. Body text uses Atkinson
Hyperlegible. Both fonts are free (SIL Open Font License); the full rules are in `DESIGN.md` at the project root.

## Rules

- **Space:** keep free space around the logo at least as high as the capital B of "Buildit".
- **Smallest size:** the full logo at least 100 px wide on screen (25 mm in print); the mark alone at least 16 px.
- **Keep it as it is:** do not stretch, rotate, recolour, outline, add shadows or change the gap between mark and name.
- **Contrast:** the ink version on light backgrounds, the light version on dark ones. On a busy photo, put it on a
  plain kraft or white area.
- **Brand-neutral:** do not place it next to a furniture maker's or retailer's logo (IKEA or others) in a way that
  suggests a partnership, unless there is one.

## Making the files again

All files are made from the website's own logo by `make.mjs`. After a change to the logo, run from the project folder:

```bash
node assets/brand/make.mjs
```

It needs `npm install`, a Chromium for Playwright (the same one `npm run xcheck` uses) and Python 3 with fontTools
(`pip install fonttools`).
