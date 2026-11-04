import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const upstream = resolve(root, 'third_party/cuberoot');
const output = await build({
  entryPoints: [resolve(root, 'photo_runtime/entry.mjs')],
  outfile: resolve(root, 'photo_runtime/worker.cjs'),
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  legalComments: 'inline',
  metafile: true,
  alias: {
    '@cuberoot/puzzle-solvers/cube-moves': resolve(upstream, 'core/packages/puzzle-solvers/src/cube-moves.ts'),
    '@cuberoot/puzzle-solvers/kociemba/cube': resolve(upstream, 'core/packages/puzzle-solvers/src/kociemba/cube.ts'),
  },
  banner: { js: '// Generated from pinned CubeRoot sources; see third_party/cuberoot/NOTICE.md. Do not edit.' },
});
const files = Object.keys(output.metafile.inputs).sort();
const hashes = Object.fromEntries(files.map(file => [file.replaceAll('\\', '/'), createHash('sha256').update(readFileSync(resolve(root, file))).digest('hex')]));
writeFileSync(resolve(root, 'photo_runtime/sources.json'), `${JSON.stringify(hashes, null, 2)}\n`);
console.log(`Built ${relative(root, resolve(root, 'photo_runtime/worker.cjs'))} from ${files.length} source files.`);
