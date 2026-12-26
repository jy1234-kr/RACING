import { defineConfig } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const configDir = dirname(fileURLToPath(import.meta.url));

function readPackageFile(relativePath: string) {
  let dir = configDir;
  while (true) {
    const candidate = resolve(dir, 'node_modules', relativePath);
    if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return readFileSync(resolve('node_modules', relativePath), 'utf8');
}

// Package notices with the game, including when index.html is opened offline.
function softwareNotices() {
  const game = readFileSync(resolve(configDir, 'LICENSE'), 'utf8');
  const scope = 'The Rolling Start MIT licence covers original code owned by Tak-John Cheung. Music, artwork, sound effects, voice recordings, branding and third-party code have separate terms.';
  const three = readPackageFile('three/LICENSE');
  const vite = readPackageFile('vite/LICENSE.md')
    .split(/^# Licenses of bundled dependencies/m)[0].replace(/^[\s\S]*?^MIT License$/m, 'MIT License').trim();
  const notices = [['Rolling Start · Original code', game], ['Three.js', three], ['Vite module preload polyfill', vite]];
  return `<small>Licensing</small><p class="software-notice">${scope}</p>` + notices.map(([title, licence]) => {
    if (!licence.includes('Copyright') || !licence.includes('SOFTWARE.'))
      throw new Error('Check the bundled licence for ' + title);
    const text = licence.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;');
    return `<small>${title}</small><p class="software-notice">${text}</p>`;
  }).join('');
}

export default defineConfig(({ mode }) => ({
  plugins: [{
    name: 'software-notices',
    transformIndexHtml: () => [{
      tag: 'template', attrs: { id: 'software-notices' }, children: softwareNotices(), injectTo: 'body'
    }]
  }],
  base: mode === 'offline' ? '/' : './',
  server: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
  },
  build: {
    assetsInlineLimit: mode === 'offline' ? 100_000_000 : 4096,
  },
}));
