# The true size of things

A globe where you can pick up a country and put it down somewhere else, with a flat Mercator map in the corner that shows how badly that projection stretches things.

This is an early, scruffy version, built to find out whether picking countries up is fun.

## Running it

Needs Node with npm 11.10 or later, and Python 3 for the little web server.

```
npm install
npm start
```

Then open http://localhost:5173. `npm test` checks the map maths.

## How to use it

- Drag to turn the globe. Scroll or pinch to zoom.
- Tap a country to pick it up, turn the globe underneath it, then tap again to drop it.
- On a keyboard: arrows turn, plus and minus zoom, space picks up and drops.
- Click the flat map to make it bigger.
- Reload to put everything back.

## Where the borders come from

[Natural Earth](https://www.naturalearthdata.com/) 5.1.2, 1:50m, which is public domain. `data/countries.json` is a cut-down copy made by `scripts/build-data.mjs` from `ne_50m_admin_0_countries.geojson` and `ne_50m_admin_0_map_units.geojson`. Natural Earth draws borders by who controls the land, so Crimea is part of Russia in this data.
