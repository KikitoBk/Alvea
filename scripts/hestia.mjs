/**
 * Builds Hestia (decision 0037) into the site: apps/web/public/hestia.
 * Hestia is its own repository, a git submodule at the commit Alvéa was tested
 * with; it keeps its own packages, so neither has to follow the other's.
 */
import { execFileSync } from 'node:child_process';
import { cp, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const hestia = path.join(root, 'modules/hestia');
const out = path.join(root, 'apps/web/public/hestia');
const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, stdio: 'inherit' });

if ((await readdir(hestia).catch(() => [])).length === 0) run(root, 'git', 'submodule', 'update', '--init', 'modules/hestia');
run(hestia, 'pnpm', 'install', '--frozen-lockfile');
run(hestia, 'pnpm', 'embed');
await rm(out, { recursive: true, force: true });
await cp(path.join(hestia, 'apps/web/dist-embed'), out, { recursive: true });

let size = 0;
for (const f of await readdir(out, { recursive: true })) size += (await stat(path.join(out, f))).size;
console.log(`Hestia prête : ${(size / 1e6).toFixed(1)} Mo dans apps/web/public/hestia`);
