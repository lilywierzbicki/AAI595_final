# Assets: generation and inspection notes

The machine-readable list is `public/manifest.json`, served at `/assets/manifest.json`. Every file listed there exists.

## Budget

The Higgsfield account is on the free plan with **10 credits**, and all 10 are spent.

- Nano Banana Pro at 2K costs 2 credits per image. Five images were generated.
- Nano Banana (1 credit) is refused on the free plan ("Requires basic plan or higher").
- Meshy multi-image-to-3D costs **20 credits** (cost was checked before submitting), so **no GLB was generated**.

## Generated images and verdicts

Every image was viewed at full size before and after processing.

| # | Raw file (`raw/`) | Higgsfield job | Verdict |
|---|---|---|---|
| 1 | `heart-34-v1.png` (2048²) | `ee4f241e…` | **Accepted.** Anterior three-quarter view. All anatomy is plausible: SVC on the patient's right, aortic arch with brachiocephalic, left carotid and left subclavian stubs, blue pulmonary trunk and arteries, red left pulmonary vein stubs, right atrium and auricle, left auricle, LAD in the anterior interventricular groove with diagonals, RCA, blue coronary veins, IVC stub, apex inferior-left. Sculpted and semi-realistic, not photographic, no gore. Minor blotchy tone on the pulmonary trunk, which isn't noticeable at UI size. |
| 2 | `heart-turnaround-v1.png` (3168×1344) | `675c624d…` | **Accepted** (3 views, referenced from #1). The front view matches #1. The left-lateral view shows the LV, left auricle, pulmonary veins, circumflex/AV groove and the arch in profile. The posterior view shows the LA with pulmonary veins, coronary sinus, the right pulmonary artery behind the aorta, and the SVC/IVC on the patient's right. Caveat: the IVC is drawn as a transected stub with its opening facing the viewer. |
| 3 | `heart-cutaway-v1.png` (2048²) | `b383d8f4…` | **Accepted.** Glass-like anterior shell over four chambers and the septum. Tricuspid and mitral leaflets have chordae and papillary muscles; aortic and pulmonary cusps are shown. Blue streams run SVC/IVC → RA → RV → pulmonary trunk; red streams run pulmonary veins → LA → LV → aorta. Particle sprays leave the vessel ends. Most were removed in processing and small tails remain. This image also serves as the spec §5 blood-flow reference. |
| 4 | `ambient-bg-v1.png` (2752×1536) | `8a2c1aed…` | **Accepted after toning.** Palette is correct. The raw lower-left teal was too dark for overlying text, so `tools/ambient.py` pulls the whole image 30–75% toward Porcelain and re-dithers it to stop banding. ECG lines were left out on purpose because the ECG is procedural. |
| 5 | `materials-v1.png` (2752×1536) | `dfd05505…` | **Accepted.** Board order: top row is soft tissue, translucent tissue, oxygenated blood, deoxygenated blood; bottom row is artery wall, vein wall, illuminated vascular paths, educational plaque. The palette matches. It was split into eight 512px matcaps. |

No regenerations were needed, and no budget was left for any.

## Processing

- `tools/process.py key`: estimates the flat studio background from the border, builds a solid silhouette core with hole fill, and applies a soft colour-distance alpha only in a thin edge band. It reopens real background pockets (flat areas with mean distance < 4, such as under the aortic arch) and leaves pale tissue such as valve leaflets solid. It also decontaminates edge colour and trims the result. The cutaway uses `--open 9 --lo 3 --hi 18 --band 10` so the translucent shell stays and the particle sprays are cut.
- Output is WebP via `cwebp -m 6 -sharp_yuv`. Desktop files are ≤ 2048px (2560px for the background) and `@mobile` files are ≤ 1024px (600px for the turnaround views).
- `tools/matcaps.py`: detects the spheres, crops each to a circle and fills the area outside the circle with the rim colour.
- `tools/silhouette.py`: traces #1 into `ui/heart-outline.svg` (149 points, about 2 KB, `stroke="currentColor"`) for the loader line-drawing and the nav icon. This keeps the shape anatomical and original rather than a valentine heart.
- `tools/manifest.py`: rebuilds `manifest.json` from the files on disk and asserts that each one exists.

All shipped files total about 686 KB, desktop and mobile together. The raw PNGs (about 30 MB) are not served.

## Not produced

- **3D GLB (spec 4):** not affordable (20 credits needed, 10 available). The frontend should keep the procedural model (CONTRACT §2 coordinates). With more credits, `multi_image_to_3d` on the turnaround crops would at best give one fused exterior mesh. That would only work as an optional shell and would have no separable chambers.
- **Diagnostic focus reference (spec 6):** no credits left. The marker, annotation line and panel are code UI in any case.
- **Optional sequences (spec 8):** no credits left. The still references cover the needed geometry.

## Caveats for the frontend

- The cutaway's translucent shell looks slightly milky on Midnight. It is best on Porcelain or teal surfaces.
- The side view has a small irregularity on the left auricle rim, which isn't visible at UI sizes.
- The matcap lighting is view-relative and does not bake shadows onto the model. The translucent swatches contain some board grey, so real opacity should come from the shader.
