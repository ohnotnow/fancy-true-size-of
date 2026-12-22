// Boils the Natural Earth files down to just what we need: name, colour, population, outlines.
// Usage: node scripts/build-data.mjs <admin_0_countries.geojson> <admin_0_map_units.geojson>
import { readFileSync, writeFileSync } from 'node:fs';

const [countriesFile, unitsFile] = process.argv.slice(2);
const load = (path) => JSON.parse(readFileSync(path, 'utf8')).features;

// These two have territories on other continents. Using the separate units means
// picking up France doesn't bring French Guiana along with it.
const SPLIT = ['FRA', 'NLD'];

const features = [
  ...load(countriesFile).filter((f) => !SPLIT.includes(f.properties.ADM0_A3)),
  ...load(unitsFile).filter((f) => SPLIT.includes(f.properties.ADM0_A3)),
];

// The everyday English names, apart from a few that are too formal or out of date.
const RENAME = {
  "People's Republic of China": 'China',
  'Turkish Republic of Northern Cyprus': 'Northern Cyprus',
  'Czech Republic': 'Czechia',
};

const round = (n) => Math.round(n * 1000) / 1000;

const countries = features.map(({ properties: p, geometry: g }) => ({
  name: RENAME[p.NAME_EN] ?? p.NAME_EN,
  colour: p.MAPCOLOR7,
  people: p.POP_EST,
  polygons: (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((rings) =>
    rings.map((ring) => ring.map(([lon, lat]) => [round(lon), round(lat)])),
  ),
}));

writeFileSync(new URL('../data/countries.json', import.meta.url), JSON.stringify(countries));
console.log(countries.length + ' countries written');
