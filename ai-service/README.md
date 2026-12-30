# Photo analysis and validation

Start with server.py. It binds a loopback listener, then installs a Linux seccomp filter denying new sockets, outbound connections and io_uring setup before importing the model runtime. The worker exits if it cannot install the filter. Running the API module directly would skip this startup boundary. Express sends raw bytes and the MIME type over loopback. The service checks a private bearer token. Inference requires no third-party API.

The separate weights.py installer downloads Google's MediaPipe Face Landmarker float16 v1 archive and SelfieMulticlass float32 v1 segmenter. Paths and SHA-256 digests are pinned in that file. Review the [face landmark model](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker) and [segmentation model](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter) terms before distributing or launching. Model binaries are excluded from Git. LiteRT runs the individual tensors directly.

## Interpretation

The decoder applies orientation and ICC conversion, assuming sRGB when untagged. The detector checks for a single frontal face. Five small landmark patches constrain the face-skin mask to the forehead, cheeks and two sides of the jaw. Both cheeks plus at least one other region must survive. Clustering selects a dominant Lab colour after trimming extreme lightness. The two jaw samples share one vote. The result is the component-wise median of region colours.

Depth uses L* cut points 30, 42, 54, 66 and 78. Undertone uses chroma, hue angle and agreement across regions. Neither classification has been fitted to measured skin references. Confidence describes image consistency. Fewer than four regions, maximum regional ΔE00 above 6 or Laplacian variance below 30 limits confidence. Strong disagreement, clipping, pose, blur or extreme casts trigger a retake. Makeup, filters and occlusion can still pass undetected.

Only verified shade rows tagged D65-2 (CIELAB, D65 illuminant, 2° observer) are eligible. Admins must confirm the measurement protocol and record the measurement source before assigning this tag. Distances are sorted by CIEDE2000, then estimated undertone and depth agreement, price and ID. The nearest catalogue item may still be visibly different. No tolerance for a wearable match has been validated.

## Test scope

The suite uses a cropped and resized scikit-image astronaut photograph, synthetic corruptions, a duplicated face, and the existing angled illustration. It checks supported encodings, EXIF and ICC handling, malformed and animated images, rejection paths and network isolation. The full smoke test checks a reference colour pair (ΔE00 about 2.0425), one-use uploads, guest privacy, history, protocol exclusion, price groups and browser results with synthetic products.

These are functional tests. Before launch, collect consented repeated captures across devices, lighting and skin depths, compare with independent measurements and worn swatches, and measure rejection rates and label agreement on held-out participants. Test the effect of the exposure thresholds on very dark and light skin. No accuracy percentage is established.

## Virtual foundation renderer

POST /v1/render processes a still image with an authenticated local request. The worker uses the same orientation correction, sRGB conversion, 1280-pixel maximum side, single-face checks and region measurements as photo analysis. Output is a new PNG with no source metadata.

The renderer intersects the face oval with the skin segmentation mask, removes expanded eye, brow, lip and nose regions and feathers only toward the mask interior. It estimates a bounded Lab shift from the measured facial baseline to the selected shade. Light, medium and full coverage set blend weights of 0.35, 0.65 and 1. The renderer attenuates the shift at highlights and deep shadows. It applies the smooth layer's RGB difference to the original samples without moving landmarks or modifying facial geometry.

The regression test checks protected regions, unchanged pixels outside the mask, intensity ordering, repeatability, a zero-coverage control and fine-detail correlation in the fully covered interior. The live test covers consent, invalid images, guest access, altered preview rejection, separate accounts, pinning, downloading, saving and deletion. The test portrait and synthetic colours do not establish accuracy across real formulations, lighting, skin depths, facial hair or occlusions. A saved simulation is identifiable facial imagery and should be treated as private.
