// Gathers everything the page needs into dist/, ready to put on a web server: npm run build
// three.js comes along too, because node_modules isn't there once it's published.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const three = 'node_modules/three/';
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
for (const thing of ['style.css', 'src', 'data', 'pictures', 'textures']) await cp(thing, 'dist/' + thing, { recursive: true });
for (const thing of ['LICENSE', 'build/three.module.js', 'build/three.core.js', 'examples/jsm/postprocessing', 'examples/jsm/shaders']) {
  await cp(three + thing, 'dist/three/' + thing, { recursive: true });
}

const page = await readFile('index.html', 'utf8');
if (!page.includes(three)) throw new Error('index.html does not load three.js from ' + three + ' any more');
await writeFile('dist/index.html', page.replaceAll(three, 'three/'));
