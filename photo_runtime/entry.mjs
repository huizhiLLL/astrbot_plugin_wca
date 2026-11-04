// Host adapter only. Recognition and verification remain in the pinned upstream sources.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resizePhotoPixels } from '../third_party/cuberoot/core/packages/shared/src/cube-photo/pixels.ts';
import { locateCubePhoto, analyzeCubePhoto } from '../third_party/cuberoot/core/packages/shared/src/cube-photo/analyze.ts';
import { photoRecognitionSets } from '../third_party/cuberoot/core/packages/shared/src/cube-photo/lookup.ts';
import { loadAlg } from '../third_party/cuberoot/core/packages/shared/src/alg.ts';

async function main() {
  const parts = [];
  let size = 0;
  for await (const part of process.stdin) {
    size += part.length;
    if (size > 16384) throw new Error('invalid_request');
    parts.push(part);
  }
  const request = JSON.parse(Buffer.concat(parts).toString('utf8'));
  const { width, height } = request;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 32 || height < 32
    || width > 4096 || height > 4096 || width * height > 16_000_000) throw new Error('invalid_image');
  const raw = readFileSync(resolve(request.imagePath));
  if (raw.length !== width * height * 4) throw new Error('invalid_image');
  const pixels = resizePhotoPixels({ width, height, data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length) });
  const { corners } = locateCubePhoto(pixels);
  const result = { width: pixels.width, height: pixels.height, corners, status: 'no-grid', results: [], applicableSets: [],
    assumptions: { f2lSolved: true, standardColorScheme: true } };
  if (!corners) return result;
  let libraries;
  const loaded = new Map();
  const analysis = await analyzeCubePhoto({ pixels, corners, corrections: {} }, async set => {
    if (!libraries) libraries = JSON.parse(readFileSync(resolve(request.catalogPath), 'utf8'));
    if (!loaded.has(set)) loaded.set(set, loadAlg('3x3', set, { loader: async (_puzzle, slug) => {
      if (!libraries[slug]) throw new Error('catalog_unavailable');
      return libraries[slug];
    } }));
    return loaded.get(set);
  });
  result.status = analysis.recognition.status;
  if (result.status === 'corners-only') result.assumptions.f2lSolved = 'not-required';
  return { ...result, ...analysis, applicableSets: photoRecognitionSets(analysis.recognition) };
}

main().then(result => process.stdout.write(JSON.stringify(result))).catch(() => {
  process.stdout.write(JSON.stringify({ error: 'invalid_image' }));
  process.exitCode = 1;
});
