/**
 * Rebuilds dist/server.js from server/src, on Penpot's own code. Only needed
 * when either changes: the result is committed. Needs git, Java 21+ and the
 * Clojure command line tools.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(`${here}/penpot.json`, 'utf8'));
const source = `${here}/.cache/penpot-${version}`;
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

if (!existsSync(source)) run('git', ['clone', '--depth', '1', '--branch', version, 'https://github.com/penpot/penpot', source], here);
run('clojure', ['-Sdeps', JSON.stringify({}).replace('{}', `{:deps {penpot/common {:local/root "${source}/common"} penpot/frontend {:local/root "${source}/frontend"} penpot/library {:local/root "${source}/library"}}}`), '-M:build', 'release', 'server'], `${here}/server`);
