# The true size of things

A globe where you can pick up a country and put it down somewhere else, with a flat Mercator map in the corner that shows how badly that projection stretches things.

Countries come up like stubborn bits of turf, leaving a hole and some surprised worms, and land like a heavy gummy sweet on a waterbed. The ripple is scaled to their true size: Luxembourg goes "blip", Russia makes the whole planet wobble.

![Finland dropping in on the Democratic Republic of the Congo, with a loaf of bread full of fish](screenshot.png)

Have a go at https://ohnotnow.github.io/fancy-true-size-of/.

## Running it

Needs Node with npm 11.10 or later, and Python 3 for the little web server.

```
git clone https://github.com/ohnotnow/fancy-true-size-of.git
cd fancy-true-size-of
npm install
npm start
```

Then open http://localhost:5173. `npm test` checks the map maths and the data.

Every push to `master` is tested, built with `npm run build`, and published to GitHub Pages.

## How to use it

- Drag to turn the globe. Scroll or pinch to zoom.
- Tap a country to pick it up, turn the globe underneath it, then tap again to drop it. The yellow outline shows where it will land, and whatever is underneath lights up in blue with its name. You can pick the same country up again and try it somewhere else.
- On a keyboard: arrows turn, plus and minus zoom, space picks up and drops.
- Click the flat map to make it bigger.
- Reload to put everything back.

If your system asks for reduced motion, the shaking, rippling, flying turf and wobbling are switched off, and the balloon just appears and disappears. The picture drops in sharpness by itself on machines that can't keep up.

## How it's put together

- `src/main.js`: the scene, the controls, and the pick up, hang and drop sequence
- `src/shaders.js`: everything drawn by the graphics chip (ground, sea, clouds, air, soil, glow, dust, worms), and the ripple that bends all of it
- `src/effects.js`: dust, flying turf, splashes, worms and the start of each ripple
- `src/mesh.js`: turns outlines into slabs of ground
- `src/minimap.js`: the flat map and its jelly
- `src/visit.js`: what happens after a landing, and when: the swoop, the balloon, the brass tack, the party
- `src/balloon.js`: the flat map's version of a country, which floats off the map and gets popped
- `src/party.js`: who comes, what they bring, and everything that gets thrown
- `src/scenes.js`: what happens once the food is on the table. To see one on purpose, type `app.party.next = 'thief'` in the browser console before you drop something
- `src/thief.js`: the worm
- `src/banter.js`: the words
- `src/csv.js`: reads the data files
- `scripts/draw.py` and `scripts/cut-out.py`: make the pictures of the treats
- `src/facts.js`: the one-line comparisons you get when a country lands
- `src/sound.js`: the noises, all generated in the browser
- `src/geo.js`: the map maths

## Where the pictures come from

The satellite, city lights and height maps in `textures/` are NASA Earth Observatory images, shrunk with `sips`. The first and last are Blue Marble Next Generation and the lights are Black Marble 2016. The originals are under https://assets.science.nasa.gov/content/dam/science/esd/eo/images/ :

- `day-8k.jpg` and `day-4k.jpg`: `bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x10800.jpg`
- `night.jpg`: `imagerecords/144000/144898/BlackMarble_2016_3km.jpg`
- `height.jpg`: `bmng/topography/gebco_08_rev_elev_5400x2700.jpg`

The clouds are made up by a shader when the page loads.

## Dropping in

One country doesn't land *on* another, it drops *in* on it. After the wobble, the camera swoops in while a second copy of the visitor peels off the flat map, at the size the flat map claims it is next to the host, and hangs there like a balloon. After a couple of seconds, or as soon as you tap, a brass tack goes in and it sags, with a sad trombone, until it's exactly the shape and size of the real one. Then you get the truth. A country the flat map shrinks puffs up to its real size instead. Tap again to skip to the end. If the flat map is within about 25% of the truth, there's no balloon and the card says so. Antarctica doesn't get one either, because on a Mercator map it goes on for ever.

Then there's a party. The visitor brings something, the host gets something out, and the neighbours lob theirs in through the window. Then something happens, and never the same thing twice running. About one party in three is a food fight, usually because two of them have had the same idea ("Call that a doughnut? THIS is a doughnut!"). Otherwise somebody throws one thing and wishes they hadn't, or eats the ammunition, or lies in wait, or a worm pinches the food, or they all just swap and say yum. The famous rivals always fight.

Everything stays on the table afterwards. Tap the food to throw it yourself, or tap its name for a card about it. The card only links to Wikipedia when there's a real page. Turn or zoom the globe and everyone goes home.

Four files decide what happens, and all of them are meant to be edited. `npm test` checks them.

**`data/treats.csv`** is what each country might bring. We're after what you'd buy from a hatch on the way home, not the postcard rack. Corrections from people who live there beat anything we found on the web.

- `country` has to match a name in `data/countries.json`. Every country needs at least one treat, and `npm test` checks.
- `what` explains it to a seven-year-old, and `wikipedia` is the title of an English Wikipedia page, if there is one.
- `kind` is `food` or `other`, so that nobody ever "puts out" a baby gorilla.
- `place` is an optional latitude and longitude, for things that belong to one part of a country.
- `source` and `note` say where it came from, and what still needs checking. `shared` and the places are mostly unchecked.

**`data/looks.csv`** says what each treat looks like, for drawing its picture. See below.

**`data/fights.csv`** lists the famous rivalries, like pavlova. Each country in one needs a treat with `fight` in its `mood` column. All the other food fights come from two countries at the same party bringing the same kind of thing.

**`data/truces.csv`** is who we don't joke about. The rule is that both sides would have to laugh. `share` means they can come to the same party, but neither throws anything at the other. `quiet` is for a real war or occupation: you see how big the two countries are, and nothing else happens.

## The pictures of the treats

They were drawn by an image model (FLUX.2 klein 4B, which is Apache 2.0) from the descriptions in `data/looks.csv`. They're cartoons, not evidence: most of the descriptions are from general knowledge, and the ones with `yes` in the `guess` column are barely that. If you know better, fix the description and draw it again.

You need a Mac with Apple silicon, [uv](https://docs.astral.sh/uv/) and about 8 GB of free memory:

```
uv run scripts/draw.py --only Claclo --again
uv run scripts/cut-out.py
```

The first one draws into `drawings/`, which isn't in git, and the second cuts out the backgrounds and saves them small in `pictures/`. Leave out `--only` to draw everything that's missing, which takes about an hour and a quarter for the lot on an M6. If you don't like what you get, try another `--seed`.

The descriptions don't mention a style, so you can have your own: `--style "Neon cyberpunk poster of {look}. Plain pure white background."`. Any other image generator will do too. Save each picture as `drawings/<picture>.png`, using the name in `looks.csv`, then run `cut-out.py`. If a picture is missing, the page uses the emoji.

Say what people look like when it matters. Left to itself, the model made nearly everybody white, including Burundi's royal drummers.

## Where the borders come from

[Natural Earth](https://www.naturalearthdata.com/) 5.1.2, 1:50m, which is public domain. `data/countries.json` is a cut-down copy made by `scripts/build-data.mjs` from `ne_50m_admin_0_countries.geojson` and `ne_50m_admin_0_map_units.geojson`. Natural Earth draws borders by who controls the land, so Crimea is part of Russia in this data.

Populations come from the same files, and are mostly for 2019. Sizes are worked out from the outlines, so they can be a few per cent away from the official figures. Antarctica is counted without its floating ice shelves.

## Licence

MIT, see [LICENSE](LICENSE). The borders are from Natural Earth and the satellite maps are from NASA, as described above.
