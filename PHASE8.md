# Phase 8 — Desktop facial intelligence lab

This phase embeds live facial features and synchronized experimental
evidence explanations in the existing desktop cockpit. The original
YOLO temporal-warning/audio policy and simulated network alert behavior
remain unchanged. It is a stationary academic demonstration.

## Run on Windows

Close the standalone webcam preview (Q), previous desktop window, and
any old manually started local feature service. Existing verified
YOLO/voice services can remain running.

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance"
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd driver-monitoring
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe webcam_demo.py --check
cd ..
cd desktop
npm.cmd start
```

No dependency changes were introduced. Phase 6's model and Python
environment (including the Pillow dependency) must already exist and
Phase 5.1 Electron dependencies must be installed. If missing, follow
PHASE6.md or DESKTOP.md. Start-DriveSense.cmd also works after initial setup.

The launcher starts the new local feature server (port 8003), and
starts/reuses fatigue (8001) and voice (8002) in their separate virtual
environments. The proximity simulation is contained within the gateway.
The desktop should show four online services once they finish loading.
On the browser fallback, manually start the feature service using:
```powershell
cd driver-monitoring
.\.venv\Scripts\python.exe feature_server.py
```

Select Start monitoring once, provide camera permission, and open the
Fusion navigation section. The facial analysis checkbox can be disabled
at any time without stopping the original YOLO monitoring.

## What is new

- Live EAR and MAR, sampled candidate blink and sustained mouth-opening
  counts, and approximate pose (XYZ). Counts may miss rapid events.
- A 30-second rolling EAR/MAR chart computed from measured ratios, not
  a fabricated risk score.
- Explanations of aligned-open, aligned-closure, mixed, or unknown
  evidence, including the paired YOLO prediction and confidence.
- Each model works from the same consented camera feed; asynchronous
  landmark requests use single-image inference on a bounded loopback
  JPEG endpoint and only one feature request is in flight. A fresh
  landmark JPEG (within 500 ms and not already used) can be reused
  for the YOLO request, preserving exact frame pairing. When no pair
  is available, the original YOLO path captures independently and
  the experimental fusion status is unknown.
- Missing samples and gaps above 500 ms interrupt candidate duration
  tracking. Live landmark readings expire after 1.5 s and paired
  evidence expires after 5 s or lost continuity. If the landmark
  service fails, basic YOLO monitoring remains operational. Actual CPU
  throughput may reduce sampling coverage.
- The feature API processes frames in memory, checks JPEG format/size
  and loopback origin, and does not save images. The existing local
  app requires user consent to start the camera.
- Experimental thresholds are the same as Phase 7A (not calibrated).
  The prototype does not claim an aligned-open observation establishes
  safety, or that the mouth candidates are yawns. No additional alert
  policy or vehicle control is driven by the fusion state.

## Verification

43 automated checks passed: 15 geolocation tests, 17 dashboard/alert/
feature-policy tests, 2 simulated dashboard integration tests,
5 desktop-launcher tests, and 4 Python feature-server tests. The
simulated integration test verified that the exact same JPEG object
is passed to both APIs and that disabling features leaves original
YOLO monitoring running. The Python tests use a fake analyzer. The
full Playwright UI smoke test was extended with a fake landmark server
but could not run here because the Chromium executable was absent.
Actual Windows app visual layout, MediaPipe API throughput, camera,
physical audio and paired prediction accuracy require target-device
validation.

References to model/API provenance are in PHASE6.md. Next: benchmark
the combined system with consented labeled examples, then consider
the 3D vehicle digital twin and multilingual voice assistant.
