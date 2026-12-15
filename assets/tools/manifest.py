"""Write assets/public/manifest.json (CONTRACT §6) from the files actually on disk."""
import json
from pathlib import Path
from PIL import Image

PUB = Path(__file__).resolve().parents[1] / "public"

def entry(id, role, stem, critical, usage, notes, ext="webp", mobile=True):
    p = PUB / f"{stem}.{ext}"
    e = {"id": id, "role": role, "path": f"/assets/{stem}.{ext}",
         "mobilePath": f"/assets/{stem}@mobile.{ext}" if mobile else None}
    if ext == "webp":
        w, h = Image.open(p).size
        e.update(width=w, height=h)
    else:
        e.update(width=None, height=None)
    e.update(bytes=p.stat().st_size, critical=critical, usage=usage, notes=notes)
    if mobile:
        m = PUB / f"{stem}@mobile.{ext}"
        assert m.exists(), m
        e["mobileBytes"] = m.stat().st_size
    assert p.exists(), p
    return e

A = [
 entry("heart-ref-threequarter", "reference", "heart/heart-threequarter", True,
   "Primary heart reference (anterior three-quarter). Transparent cut-out. Use as: (a) the loader-to-hero poster that cross-fades into the live 3D heart at the same screen position, (b) the static heart for prefers-reduced-motion and the no-WebGL fallback, (c) proportion/colour reference for the procedural model and shaders.",
   "Anatomy checked: SVC (blue) right, aorta arch with 3 branch stubs, pulmonary trunk/arteries blue, left pulmonary veins red stubs, RA+auricle, LAD in anterior interventricular groove, RCA, apex down-left. Keyed from flat studio grey; decontaminated edges; reads well on Porcelain and Midnight."),
 entry("heart-ref-front", "reference", "heart/heart-front", False,
   "Anterior view reference for modelling and the Explorer 'reset view' framing. Optional still for the accessible non-3D alternative.",
   "Cropped from a 3-view turnaround generated with the three-quarter image as reference; consistent anatomy and palette. Lower resolution (~780x1180)."),
 entry("heart-ref-side", "reference", "heart/heart-side", False,
   "Left-lateral reference: LV, left auricle, left pulmonary veins, circumflex groove, aortic arch profile.",
   "Same turnaround. Small edge irregularity at the auricle's left rim (not visible at UI sizes)."),
 entry("heart-ref-rear", "reference", "heart/heart-rear", False,
   "Posterior reference: LA with pulmonary vein stubs, coronary sinus, right pulmonary artery passing behind the aorta, SVC/IVC on the patient's right.",
   "Same turnaround. IVC opening is stylised (shown as a transected stub); treat as approximate."),
 entry("heart-ref-cutaway", "reference", "heart/heart-cutaway", False,
   "Interior reference: four chambers, septum, tricuspid/mitral leaflets with chordae and papillary muscles, aortic/pulmonary cusps, blue (SVC/IVC->RA->RV->pulmonary trunk) and red (pulmonary veins->LA->LV->aorta) particle streams. Guides internal geometry, valve placement and flow-path splines. Usable as the reduced-motion still for Chambers/Valves/Circulation.",
   "Doubles as the section-5 blood-flow reference (no separate flow image generated: credits exhausted). Translucent glass shell is semi-transparent in the alpha; looks best on light/teal surfaces, slightly milky on Midnight. Small particle tails remain at vessel ends by design."),
 entry("ambient-background", "background", "background/ambient-porcelain", True,
   "Fixed full-viewport ambient layer (object-fit: cover) beneath the procedural ECG canvas: Porcelain base, faint mint glow upper-right (behind the heart), faint teal at far lower-left, aqua edge light on the right. Darken with an overlay for explorer mode rather than swapping images.",
   "Generated without ECG lines on purpose (the ECG is procedural). Toned 30-75% toward Porcelain so Midnight/Slate text keeps contrast; grain blurred out and re-dithered to avoid WebP banding. Lower-left is the darkest area: keep the disclaimer contrast-checked there or nudge the overlay."),
 entry("material-board", "reference", "materials/material-board", False,
   "Shader/material reference board (2 rows x 4): soft tissue, translucent tissue, oxygenated blood, deoxygenated blood / artery wall, vein wall, illuminated vascular paths, educational plaque.",
   "Consistent with the heart palette. No text baked in; order documented in NOTES.md."),
]
mats = [("tissue-soft", "Myocardium base look (MeshMatcapMaterial or as a lighting reference for the custom tissue shader)."),
        ("tissue-translucent", "Translucent exterior when zooming into internal chambers; combine with shader opacity/fresnel."),
        ("blood-oxygenated", "Oxygenated blood particles / left-heart flow paths."),
        ("blood-deoxygenated", "Deoxygenated blood particles / right-heart flow paths."),
        ("artery-wall", "Aorta and coronary artery tubes."),
        ("vein-wall", "Vena cavae, coronary veins (translucent, pair with opacity)."),
        ("vascular-glow", "Highlighted coronary/illuminated path state; also the conduction-pathway highlight."),
        ("plaque", "Educational coronary-narrowing demo plaque lining (always labelled as an educational example).")]
for name, use in mats:
    A.append(entry(f"matcap-{name}", "texture", f"materials/matcap-{name}", False,
                   use + " 512px matcap; sample in view space.",
                   "Matcap lighting is view-relative, not a baked shadow on the model. Translucent swatches include some board grey inside the sphere; drive real transparency from the shader.",
                   mobile=False))
A.append(entry("heart-outline-svg", "ui", "ui/heart-outline", True,
   "Original anatomical heart silhouette (traced from our three-quarter reference, not a valentine shape) as a single stroke path, viewBox 0 0 1000 1000, stroke=currentColor. Use for the loader's line-drawn heart (stroke-dashoffset), and scaled down for the nav icon. ui/heart-outline.json has the same polygon points for canvas drawing.",
   "149 points, ~2 KB. Silhouette only; internal groove lines should be drawn in code if wanted.",
   ext="svg", mobile=False))

manifest = {
  "version": "1",
  "generatedBy": "asset pipeline; source images: Higgsfield Nano Banana Pro 2K; processing: assets/tools/*.py",
  "assets": A,
  "glb": {"available": False, "path": None, "meshNames": [], "coordinateSystem": "CONTRACT §2",
          "notes": "Not generated. The Higgsfield account is on the free plan with 10 credits; Meshy multi-image-to-3D costs 20 credits (preflighted), and all 10 were used on the stills above. The frontend should build the procedural anatomical heart (separable chambers, valves, vessels, flow paths) as planned. If credits are added, the best input is the front/side/rear turnaround (multi_image_to_3d), which would still produce a single fused exterior mesh, usable only as an optional shell."},
  "notGenerated": [
    {"spec": "6. Diagnostic focus reference", "reason": "Out of credits; the marker/annotation/panel is UI the frontend builds in code anyway."},
    {"spec": "8. Optional anatomical sequences", "reason": "Out of credits; the front/side/rear/cutaway stills cover contraction geometry and chambers."},
    {"spec": "5. Separate blood-flow reference", "reason": "Covered by the cutaway's blue/red particle streams."}
  ],
}
manifest["totalBytes"] = sum(a["bytes"] + a.get("mobileBytes", 0) for a in A) + (PUB / "ui/heart-outline.json").stat().st_size
(PUB / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(len(A), "assets", manifest["totalBytes"], "bytes")
