# repix

A pixel-art editor with a 1024×1024 canvas for drawing and animating. Works both locally and on GitHub Pages without any compilation or external tools.

## Run

Node.js 24: `npm start`, then open http://127.0.0.1:4173. For other ports, set the environment variable `PORT`.

## Controls

- Brush - B, Eraser - E, Fill - G, Eyedropper - I, Line - L, Rectangle - R, Circle - U, Selection - M, Object Selection - W.
- "Object" selects a connected drawing of different colors or a closed outline. Touching parts are selected together; this is geometric selection, without AI.
- Ctrl+C and Ctrl+V copy the selected area between frames in the current editor.
- The brush size in the interface ranges from 8 to 16, defaulting to 8. The visible thickness corresponds to the legacy 1–8 scale on a 64×64 canvas. The outline on the canvas shows the exact brush area.
- The −1° and +1° buttons immediately rotate the current frame around the center of the canvas. On consecutive clicks, the angle is calculated from the unmodified original; parts extending beyond the canvas edges are cropped. Copies preserve the original and angle until further editing.
- Selections can be dragged and moved with the arrow keys; Shift + Arrow shifts by 16 pixels. Enter applies the move, and Escape cancels it.
- "Copy to Next" copies the selection to the next frame. If no next frame exists, a copy of the current frame is created.
- Frames can be reordered by dragging; on a touch screen, press and hold the frame first.
- After clicking on the canvas or a frame, Ctrl+Z undoes drawing only for that specific frame. After clicking on other areas, it undoes the last action across the entire project. The undo buttons preserve the selected context. Ctrl+Shift+Z / Ctrl+Y redoes the action.
- Ctrl + Scroll zooms the canvas, not the page. The percentage button fits the canvas into the available space.
- "Preview" opens an animation window with pause controls and frame rate options of 6, 12, 24, 30, 60, or 120 fps. Spacebar starts playback / toggles pause.
- The default theme is blue; the "Page Color" button with a colored circle next to the light/dark theme toggle lets you choose a custom page color. The choice is saved and is also available in the preview window. Both the preview and GIF export use the full 1024×1024 resolution.

The latest work is automatically saved in IndexedDB for this browser and URL. Legacy autosaves from localStorage are read and migrated without deleting the original. Empty frames and copies use sparse pixel blocks; when editing, only modified blocks are copied. Thumbnails update only for visible frames, while export, object selection, and rotation run in a Web Worker. Download important projects via "Save Project"; `.repix` files can be reopened via "Load". Clearing browser data deletes autosaves. The local site and the published URL maintain separate storage.

## Formats

`.repix` — JSON version 2: a palette and 32×32 pixel blocks compressed using run-length encoding for identical colors. A transparent pixel is represented by zero in the palette. Supports up to 500 frames; incoming file size is limited to 64 MB. Legacy version 1 format is supported: when opened, a 64×64 project is upscaled to 1024×1024 using nearest-neighbor scaling without blurring. There is no canvas size selector in the interface.

GIFs are exported at 1024×1024 with transparency, LZW compression, and infinite looping. Up to 255 opaque colors are preserved accurately; richer palettes are quantized to a color cube. GIF stores frame delays in hundredths of a second: 120 fps cannot be represented exactly, and the actual playback speed of high frame rates depends on the viewer application.

## Testing and Deployment

`npm test` — runs unit tests for per-frame undo history, global history, frame reordering and deletion, resets, file validation, and drawing.

For GitHub Pages: push the project to the `main` branch, then in Settings → Pages select GitHub Actions. The `.github/workflows/pages.yml` workflow verifies the tests and publishes only the site files.

Icons: [Lucide](https://github.com/lucide-icons/lucide/tree/0.468.0), version 0.468.0, ISC License. The SVGs and license are stored in `src/icons`. No external network requests are made at runtime.
