// Upstream behavior regressions, using the vendored source and representative fixtures.
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = String.raw`
import assert from 'node:assert/strict';
import fixture from './tests/fixtures/expected.json';
import { SOLVED_FACELET } from './third_party/cuberoot/core/packages/shared/src/cube_facelet.ts';
import { parseScramble } from './third_party/cuberoot/core/packages/puzzle-solvers/src/cube-moves.ts';
import { applyMoves, fromFaceletString, toFaceletString } from './third_party/cuberoot/core/packages/shared/src/timer/reconstruct/state.ts';
import { completeLastLayer } from './third_party/cuberoot/core/packages/shared/src/cube-photo/recognize.ts';
import { findPhotoAlg, findPhotoAlternatives, photoAlgSets, photoAlgGoal, photoAufOnly } from './third_party/cuberoot/core/packages/shared/src/cube-photo/lookup.ts';
let checked=0;
for (const facelet of Object.values(fixture.states)) for (const auf of ['', 'U', 'U2', "U'"]) {
  const state=applyMoves(fromFaceletString(facelet),3,parseScramble(auf));
  const rotated=toFaceletString(state);
  assert.deepEqual(completeLastLayer({U:rotated.slice(0,9),F:rotated.slice(18,21),R:rotated.slice(9,12)}),[rotated]);
  for (const set of photoAlgSets(rotated)) {
    const file=fixture.libraries[set], match=findPhotoAlg(rotated,set,file);
    assert.ok(match,set);
    for (const item of [match,...findPhotoAlternatives(rotated,match,file)]) {
      assert.ok(photoAlgGoal(set,applyMoves(state,3,parseScramble(item.alg))),set+' AUF='+auf);
      checked++;
    }
  }
}
const solved=fromFaceletString(SOLVED_FACELET);
for (const move of ['M','M2',"M' U",'M U2 M\' U']) {
  const state=applyMoves(solved,3,parseScramble(move));
  assert.ok(photoAlgGoal('cmll',state));
  assert.equal(photoAlgGoal('coll',state),false);
}
assert.equal(photoAlgGoal('cmll',applyMoves(solved,3,parseScramble('R'))),false);
for (const auf of ['U','U2',"U'"]) {
  const state=applyMoves(solved,3,parseScramble(auf));
  const match=photoAufOnly(toFaceletString(state));
  assert.equal(toFaceletString(applyMoves(state,3,parseScramble(match.alg))),SOLVED_FACELET);
}
assert.deepEqual(photoAlgSets(SOLVED_FACELET),[]);
assert.deepEqual(photoAlgSets('U'.repeat(54)),[]);
assert.deepEqual(photoAlgSets(fixture.extraStates.ell),['oll','ell','ollcp','1lll']);
const partial={candidates:[
  'URUBUFULUBUBRRRRRRRURFFFFFFDDDDDDDDDFUFLLLLLLLULBBBBBB',
  'URUBUFULUBUFRRRRRRFURFFFFFFDDDDDDDDDLULLLLLLLRUBBBBBBB',
  'URUBUFULUBULRRRRRRLURFFFFFFDDDDDDDDDRUBLLLLLLFUFBBBBBB',
].map(facelet=>({facelet}))};
const alg="S R' U' R U R U R U' R' S'";
const oll={...fixture.libraries.oll,cases:[{...fixture.libraries.oll.cases[0],name:'X (20)',algs:[[{alg}]]}]};
const match=findPhotoAlg(partial,'oll',oll);
assert.ok(match);
for (const candidate of partial.candidates) assert.ok(photoAlgGoal('oll',applyMoves(fromFaceletString(candidate.facelet),3,parseScramble(match.alg))));
assert.equal(findPhotoAlg(partial,'1lll',fixture.libraries['1lll']),null);
assert.equal(findPhotoAlg({candidates:[...partial.candidates,{facelet:fixture.states.oll}]},'oll',oll),null);
console.log('Photo logic regression passed: '+checked+' independently verified formulas, AUF, CMLL, ELL, solved and partial-state guards.');
`;
const upstream = resolve(root, 'third_party/cuberoot/core/packages/puzzle-solvers/src');
const output = await build({ stdin: { contents: source, resolveDir: root, sourcefile: 'photo-logic.ts', loader: 'ts' },
  bundle: true, platform: 'node', target: 'node22', format: 'esm', write: false,
  alias: { '@cuberoot/puzzle-solvers/cube-moves': resolve(upstream, 'cube-moves.ts'),
    '@cuberoot/puzzle-solvers/kociemba/cube': resolve(upstream, 'kociemba/cube.ts') } });
await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].contents).toString('base64')}`);
