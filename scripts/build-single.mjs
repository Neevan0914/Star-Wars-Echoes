// Inlines the Vite build (dist/) into one self-contained HTML file that runs offline.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'dist';
const out = process.argv[2] ?? 'echoes-of-the-light.html';
let html = readFileSync(join(dist, 'index.html'), 'utf8');
const read = (p) => readFileSync(join(dist, p.replace(/^\.\//, '')), 'utf8');

html = html.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/g, (_, src) =>
  `<script type="module">${read(src).replace(/<\/(script)/gi, '<\\/$1')}</script>`);
html = html.replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/g, (_, href) => `<style>${read(href)}</style>`);
if (html.includes('./assets/')) throw new Error('Unresolved asset reference left in the HTML');

writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
