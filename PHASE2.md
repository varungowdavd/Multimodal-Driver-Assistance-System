# Phase 2 — Temporal fatigue monitoring

This research-demo phase builds on the existing YOLO API. It is intentionally single-subject, local-only and stationary. It does not provide real-world driver safety assurance or activate vehicle controls.

## Step 1 — Update the development branch

Stop the previous Uvicorn server with Ctrl+C. From the existing repository, confirm a clean working tree.

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance"
git status --short
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd yolo-model-server
.\.venv\Scripts\Activate.ps1
python -m unittest discover -s tests -v
python -m uvicorn app:app --host 127.0.0.1 --port 8001
```

Expected: 23 tests (11 Phase 1 + 12 Phase 2), all passed. The automated tests use a simulated predictor; an actual camera and checkpoint are not tested by these tests. Phase 2 adds no new external package dependencies.

## Step 2 — Confirm the actual class mapping

In another PowerShell terminal, run:

```powershell
Invoke-RestMethod http://127.0.0.1:8001/health | ConvertTo-Json -Depth 5
```

HTTP 200 from Swagger is not proof that the model loaded. Only a successful health response verifies the checkpoint was loaded. Verify exact labels and their meaning with the training data/teammate. Do not infer fatigue directly from unrelated detections or map closed eyes/yawning as a calibrated fatigue diagnosis. Explicit drowsy-class IDs and optional awake-class IDs are required for configuring a session. Do not guess the IDs.

## Step 3 — Explore the API

Swagger: http://127.0.0.1:8001/docs

- POST /monitor/sessions with the confirmed drowsy/awake class IDs and experimental confidence threshold.
- POST /monitor/sessions/{session_id}/frame?sequence=1 (multipart image file); send successive sequence values with at least 0.5 s between and no more than 10 s gaps between accepted observations.
- GET /monitor/sessions/{session_id} for the snapshot.
- DELETE /monitor/sessions/{session_id} after testing.

Mapping IDs must exist in /health and cannot overlap. Empty or conflicting detections, unrelated classes and low-confidence detections are unknown. Each session counts three consecutive observations, resets the run for sequence/time gaps, unknown/awake input or inference failures, and emits one demo event once latched. Confirmed awake evidence rearms the latch, with a 20-second cooldown. These timing and confidence values are exploratory constants, not validated safety thresholds. Events remain local responses; GPS notifications are not integrated yet. Sessions are isolated by random UUIDs, held in memory and expire after 10 idle minutes. They do not implement authenticated identities; keep on loopback only.

## Step 4 — Optional stationary webcam demo

Check camera permissions and ensure the laptop is stationary. No images are written to disk. Open a new terminal in yolo-model-server and activate its environment.

```powershell
python monitor_camera.py --list-classes
```

Then run the script with the confirmed class IDs, using --drowsy-ids followed by one or more integer class IDs and --awake-ids followed by any confirmed awake class IDs. No default mapping is provided. Answer YES to confirm consent and stationary testing; press Q in the preview window to exit. If the model has no verified awake class, leave --awake-ids out: the latch intentionally cannot rearm automatically. Restart the demo to start a fresh session. Never run the webcam test while operating a vehicle.

## Exit criteria

- All 23 offline tests pass locally.
- Health output and class meanings have been verified.
- At least one stationary image prediction works.
- The monitor can process correctly mapped observations, including unknown cases.
- Validate behavior on appropriate stationary footage before describing any actual fatigue-detection performance.
