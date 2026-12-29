# Spin Wheel Picker

A clean, dark-mode Spin Wheel Picker built with zero dependencies (pure HTML, CSS, ES Modules, and HTML5 Canvas).

## Features

- **Main Wheel Screen (`index.html`)**
  - Clean two-column dark charcoal interface with segmented Red / Yellow / Blue / Green wheel, white center hub, and 3 o'clock pointer triangle.
  - **Entries tab**: One name per line textarea, **Shuffle** button (no Sort button), and **Remove winner after each spin** checkbox (checked by default).
  - **Results tab**: Live numbered list of picked winners (`1. ...`, `2. ...`), **Clear results** button, and one-click **Restore names to start over** when all names have been picked.
  - Turns into a solid gray wheel once all entries are picked.
  - No `Hide panel` button on the main stage.
  - Subtle audio tick and win chime with mute toggle.
  - Mathematically verified pointer landing — the winner announced, recorded in Results, and sitting under the white pointer always match.

- **Separate Winner Order Screen (`order.html`)**
  - Opens in a separate browser tab or window (via **Order setup** at the bottom-right of the sidebar, or shortcut **`Alt+O`**) so it never shows on the main wheel screen while sharing your screen.
  - Live cross-window sync via `BroadcastChannel` and `localStorage`.
  - **Drag-and-drop** list (plus Up/Down arrow buttons) to choose the exact `#1, #2, #3...` winner sequence.
  - **Duplicate-name safe**: Duplicate names (for example, two `Eric` entries) receive unique internal IDs so dragging one instance won't confuse the other.
  - **Shuffle-safe**: Shuffling the wheel on `index.html` rearranges the wheel wedges visually without scrambling your custom pick order on `order.html`.
  - Includes a toggle to enable/disable custom order, a **Spin wheel** remote button, live **Picked so far** summary, and an option to hide the **Order setup** link on the wheel screen (still accessible via `Alt+O`).
- **Responsive on All Devices**: Adapts cleanly to wide PCs, laptops, tablets (portrait & landscape), mobile phones (including small screens and short landscape), with `100dvh` sizing, safe-area insets, `16px` mobile textarea (no iOS auto-zoom), and touch drag-and-drop support via the grip handle on `order.html`.

## Run Locally

Because the app uses ES modules and cross-tab sync, serve it over HTTP from this folder:

```bash
python3 -m http.server 4173
```

Then open:

- Main wheel: `http://localhost:4173/index.html`
- Separate order screen: `http://localhost:4173/order.html`

## Verify Logic & Landing Accuracy

```bash
node tests/verify.mjs
```
