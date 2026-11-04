# CubeRoot photo recognition snapshot

- Upstream: https://github.com/2017YANR02/cuberoot.me
- Commit: `6faddd82b6d635d31d9fb2d8b00f1ebbc2f6484e`
- Imported on: 2026-11-04
- License: GNU GPL version 3; the full upstream license is in `LICENSE`.

`core/` contains the source dependency closure used by the photo worker, with
line endings normalized to LF and no algorithm changes.
`fixture.ts` is the upstream synthetic camera fixture used to generate the test PNGs.
Original copyright, provenance, and third-party attribution comments are preserved,
including the csTimer mask attribution in `timer/reconstruct/steps.ts`.

The plugin adapter is `photo_runtime/entry.mjs`. It supplies decoded RGBA pixels and
an ordered algorithm catalog to the existing recognition, completion, lookup, AUF,
and simulation functions. It does not replace the original detector or alter its
thresholds. `loadAlg` also preserves the upstream OH-CMLL merge and notation rules.

Rebuild from this checkout with `npm ci` and `npm run build:photo`; no upstream
checkout or runtime npm install is required. The generated worker and source
checksums are committed. To update the snapshot, review the upstream changes,
replace the source dependency closure, update this commit reference, rebuild,
and run the photo regression suite before shipping.

`assets/photo_catalogs.json` is a read-only snapshot of the public CubeRoot
algorithm API, downloaded on 2026-11-04. Its endpoint list and checksums are in
`assets/photo_catalogs_manifest.json`. Catalog order is preserved. Algorithm data
provenance remains in each catalog's `source` field.
