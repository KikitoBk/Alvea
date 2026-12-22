/**
 * Puts Penpot's editor in apps/web/public/penpot (decision 0022): the front
 * end of its official image, at one version checked by its digest, plus our
 * service worker and settings. Not committed: 60 MB that this rebuilds.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { rolldown } from 'rolldown';

const { version, layer } = JSON.parse(await readFile(new URL('../penpot.json', import.meta.url), 'utf8'));
const here = fileURLToPath(new URL('..', import.meta.url));
const cache = path.join(here, '.cache', `editor-${version}`);
const web = path.join(here, '../../apps/web');
const out = path.join(web, 'public/penpot');

/** Not needed to edit a design here. */
const LEFT_OUT = [/\.map$/, /^images\/(?:features|email|form|thumbnails)\//, /^plugins\//, /^wasm-playground\//, /^challenge\.html$/, /^js\/config\.js$/, /^images\/(?:on-|deco-|onboarding|login|registration|hands-on|walkthrough|penpot-)/, /^js\/translation\.(?!en|fr\.)/];

if (!existsSync(cache)) {
  console.log(`Penpot ${version}: téléchargement…`);
  const auth = await (await fetch('https://auth.docker.io/token?service=registry.docker.io&scope=repository:penpotapp/frontend:pull')).json();
  const res = await fetch(`https://registry-1.docker.io/v2/penpotapp/frontend/blobs/${layer}`, { headers: { Authorization: `Bearer ${auth.token}` } });
  if (!res.ok) throw new Error(`Docker Hub a répondu ${res.status}`);
  await mkdir(path.join(here, '.cache'), { recursive: true });
  const archive = path.join(here, '.cache', 'layer.tgz');
  const hash = createHash('sha256');
  const file = createWriteStream(archive);
  for await (const chunk of res.body) {
    hash.update(chunk);
    if (!file.write(chunk)) await new Promise((r) => file.once('drain', r));
  }
  await new Promise((r) => file.end(r));
  if (`sha256:${hash.digest('hex')}` !== layer) throw new Error('Le fichier reçu n’est pas celui attendu.');
  const temp = `${cache}.part`;
  await rm(temp, { recursive: true, force: true });
  await mkdir(temp, { recursive: true });
  execFileSync('tar', ['xzf', archive, '-C', temp, '--strip-components=3', 'var/www/app']);
  await rename(temp, cache);
  await rm(archive);
}

await rm(out, { recursive: true, force: true });
await cp(cache, out, {
  recursive: true,
  filter: async (from) => {
    const rel = path.relative(cache, from);
    return rel === '' || !LEFT_OUT.some((r) => r.test(rel) || r.test(`${rel}/`));
  },
});

// Its page, with our settings in place of its configuration.
const build = createHash('sha256').update(await readFile(path.join(here, 'web/alvea.js')));
for (const file of ['web/alvea.css', 'web/sw.js', 'dist/server.js', 'scripts/editor.mjs']) build.update(await readFile(path.join(here, file)));
const tag = `${version}-${build.digest('hex').slice(0, 8)}`;
let html = await readFile(path.join(out, 'index.html'), 'utf8');
const config = /<script src="\.\/js\/config\.js[^"]*"><\/script>/;
if (!config.test(html)) throw new Error('La page de Penpot a changé : la configuration est introuvable.');
html = html
  .replace(config, `<script src="./alvea.js?v=${tag}"></script>`)
  .replace(/<meta (?:property="og:|name="twitter:)[^>]*>\s*/g, '')
  .replace(/(href="css\/main\.css\?version=[^"]*)"/, `$1-${tag}"`)
  .replace('</head>', `  <link href="css/alvea.css?v=${tag}" rel="stylesheet" type="text/css" />\n  </head>`);
await writeFile(path.join(out, 'index.html'), html);
await cp(path.join(here, 'web/alvea.js'), path.join(out, 'alvea.js'));

// Its looks (decision 0023). Corners and capitals are written out in hundreds of
// rules: each keeps its value, but as a default our stylesheet can change.
await cp(path.join(here, 'web/alvea.css'), path.join(out, 'css/alvea.css'));
const sheet = path.join(out, 'css/main.css');
let adjusted = 0;
const css = (await readFile(sheet, 'utf8'))
  .replace(/(border(?:-[a-z]+)*-radius:)([^;}]+)/g, (_, name, value) => name + value.replace(/(?<![\w.])(?:8px|0\.5rem)(?![\w.])/g, (v) => (adjusted++, `var(--alvea-radius, ${v})`)))
  .replace(/(text-transform:\s*)uppercase/g, (_, name) => (adjusted++, `${name}var(--alvea-caps, uppercase)`));
if (adjusted < 500) throw new Error('Les styles de Penpot ont changé : vérifier web/alvea.css.');
await writeFile(sheet, css);
for (const [family, file, name] of [
  ['instrument-sans', 'wght', 'instrument-sans'],
  ['bricolage-grotesque', 'opsz', 'bricolage'],
])
  for (const set of ['latin', 'latin-ext'])
    await cp(path.join(web, `node_modules/@fontsource-variable/${family}/files/${family}-${set}-${file}-normal.woff2`), path.join(out, `fonts/alvea-${name}-${set}.woff2`));

// Render frames and workers read the same settings.
for (const page of ['rasterizer.html']) {
  const text = await readFile(path.join(out, page), 'utf8');
  await writeFile(path.join(out, page), text.replace(config, `<script src="./alvea.js?v=${tag}"></script>`));
}

const bundle = await rolldown({ input: path.join(here, 'web/sw.js'), platform: 'browser', logLevel: 'silent' });
const { output } = await bundle.generate({ format: 'iife', minify: false });
await writeFile(path.join(out, 'sw.js'), output[0].code.replace('__VERSION__', tag));
await writeFile(path.join(out, 'LICENSE'), `${await readFile(path.join(cache, 'LICENSE'), 'utf8')}\nPenpot ${version}, https://github.com/penpot/penpot/tree/${version}\nChanges: https://github.com/KikitoBk/Alvea/tree/main/packages/penpot\n`);
// A web server with folder rules of its own must not hide files starting with "_".
let size = 0;
const weigh = async (dir) => {
  for (const e of await readdir(dir, { withFileTypes: true })) e.isDirectory() ? await weigh(path.join(dir, e.name)) : (size += (await stat(path.join(dir, e.name))).size);
};
await weigh(out);
console.log(`Penpot ${tag} prêt : ${Math.round(size / 1e6)} Mo dans apps/web/public/penpot`);
