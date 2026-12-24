# Replay controls

OpenFlightPath uses shadcn/ui’s New York Button, Native Select and Card. React renders them to static HTML during development. The replay uses native controls, DOM events and the canvas renderer at runtime.

To regenerate the checked-in HTML and component utility CSS, run these commands from the repository root.

```sh
npm ci --prefix tools/ui
npm run build --prefix tools/ui
python3 src/build.py
```

Edit the control content and options in `render.tsx`. The Python builder inserts the named controls into `src/replay.fragment.html` and embeds the compiled styles and notices. The normal Python build runs offline using the checked-in outputs.

The component sources come from the official [Button registry entry](https://ui.shadcn.com/r/styles/new-york-v4/button.json), [Native Select registry entry](https://ui.shadcn.com/r/styles/new-york-v4/native-select.json) and [Card registry entry](https://ui.shadcn.com/r/styles/new-york-v4/card.json). OpenFlightPath resolves `cn` locally and imports Radix Slot from its individual package. The neutral palette follows the [shadcn/ui theming guide](https://ui.shadcn.com/docs/theming). License notices are included in `NOTICES.txt`.
