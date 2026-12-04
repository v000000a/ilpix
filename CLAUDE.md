# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- **Run app locally:** `npm start` (starts a local static server, defaults to http://127.0.0.1:4173)
- **Run tests:** `npm test` (runs Node.js built-in test runner via `node --test`)

## Architecture & Structure

`repix` is a zero-build client-side pixel art editor and animation tool that runs entirely in the browser and supports high-resolution canvases (up to 1024×1024, with dynamic canvas resizing support).

- **`src/app.js`**: Main entry point and application controller. Manages UI interactions, event listeners, drawing gestures, history scopes, and tool selection.
- **`src/model.js`**: Project state structures, serialization/deserialization, validation for `.repix` format (v1 & v2 compressed using 32×32 sparse tile grids and color-run encoding).
- **`src/raster.js`**: Core pixel manipulation primitives and copy-on-write tile-based raster implementation (`Raster`).
- **`src/core.js`**: Drawing algorithms (pencil, line, fill, rect, ellipse, object selection, extraction, rotation).
- **`src/render.js`**: Canvas rendering logic for frames and previews.
- **`src/worker.js`**: Web Worker for heavy tasks (object selection, rotation, import/export migration, GIF encoding).
- **`src/storage.js`**: Persistence layer using IndexedDB and localStorage fallbacks.
- **`test/`**: Comprehensive test suite covering raster operations, history undo/redo trees, file validation, and GIF processing.
