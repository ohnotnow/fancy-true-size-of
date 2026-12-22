# The true size of things

A globe where you can pick up a country and put it down somewhere else, with a flat Mercator map in the corner that shows how badly that projection stretches things.

Countries come up like stubborn bits of turf, leaving a hole and some surprised worms, and land like a heavy gummy sweet on a waterbed. The ripple is scaled to their true size: Luxembourg goes "blip", Russia makes the whole planet wobble.

## Running it

Needs Node with npm 11.10 or later, and Python 3 for the little web server.

```
npm install
npm start
```

Then open http://localhost:5173. `npm test` checks the map maths.

## How to use it

- Drag to turn the globe. Scroll or pinch to zoom.
- Tap a country to pick it up, turn the globe underneath it, then tap again to drop it. The yellow outline shows where it will land, and whatever is underneath lights up in blue with its name. You can pick the same country up again and try it somewhere else.
- On a keyboard: arrows turn, plus and minus zoom, space picks up and drops.
- Click the flat map to make it bigger.
- Reload to put everything back.

If your system asks for reduced motion, the shaking, rippling, flying turf and wobbling are switched off. The picture drops in sharpness by itself on machines that can't keep up.

## How it's put together

- `src/main.js`: the scene, the controls, and the pick up, hang and drop sequence
- `src/shaders.js`: everything drawn by the graphics chip (ground, sea, clouds, air, soil, glow, dust, worms), and the ripple that bends all of it
- `src/effects.js`: dust, flying turf, splashes, worms and the start of each ripple
- `src/mesh.js`: turns outlines into slabs of ground
- `src/minimap.js`: the flat map and its jelly
- `src/facts.js`: the one-line comparisons you get when a country lands
- `src/sound.js`: the noises, all generated in the browser
- `src/geo.js`: the map maths

## Where the pictures come from

The satellite, city lights and height maps in `textures/` are NASA Earth Observatory images, shrunk with `sips`. The first and last are Blue Marble Next Generation and the lights are Black Marble 2016. The originals are under https://assets.science.nasa.gov/content/dam/science/esd/eo/images/ :

- `day-8k.jpg` and `day-4k.jpg`: `bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x10800.jpg`
- `night.jpg`: `imagerecords/144000/144898/BlackMarble_2016_3km.jpg`
- `height.jpg`: `bmng/topography/gebco_08_rev_elev_5400x2700.jpg`

The clouds are made up by a shader when the page loads.

## Where the borders come from

[Natural Earth](https://www.naturalearthdata.com/) 5.1.2, 1:50m, which is public domain. `data/countries.json` is a cut-down copy made by `scripts/build-data.mjs` from `ne_50m_admin_0_countries.geojson` and `ne_50m_admin_0_map_units.geojson`. Natural Earth draws borders by who controls the land, so Crimea is part of Russia in this data.

Populations come from the same files, and are mostly for 2019. Sizes are worked out from the outlines, so they can be a few per cent away from the official figures. Antarctica is counted without its floating ice shelves.
