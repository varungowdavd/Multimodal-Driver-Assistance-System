# Phase 7A — Paired temporal evidence fusion

The previous facial-landmark webcam preview now has an optional fusion mode.
It analyzes MediaPipe EAR/MAR and YOLO on the same unannotated video frame,
rather than opening independent cameras or counting unrelated predictions.
It is an experimental two-stream visual fusion baseline, not a trained
multisensor model, probability of fatigue, or validated road-safety system.

## Windows startup

Close DriveSense Desktop and any other webcam previews. Keep the two
established Python environments; no new package installation is necessary.

In the repository root:
```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd yolo-model-server
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8001
```

In a second PowerShell terminal:
```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance\driver-monitoring"
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe webcam_demo.py --fusion
```

The preview first confirms the service identity, healthy checkpoint and
previously observed awake/drowsy class mapping. The underlying class
semantics still need validation with the model's training data.
Press Q or Esc to exit. The original landmark-only mode remains available:
`webcam_demo.py` without the fusion flag.

## Implementation

- One camera and separate Python processes. The lightweight landmark tracker
  runs each frame and the YOLO client submits a selected matching JPEG only
  to 127.0.0.1:8001, with no proxy or redirects.
- At most one asynchronous YOLO request in flight and no queued frames.
  Sampling interval is at least one second. Capture receipt time, rather
  than reply time, determines observation age. Results older than five
  seconds are unknown. Losing a usable face discards pending results.
- A valid pair requires one usable landmark face and one unambiguous,
  sufficiently confident YOLO detection associated by bounding-box centre.
  This association is heuristic and must be checked on actual examples.
- Evidence states:
  - aligned_closure: YOLO drowsy + measured eye closure of at least 0.8 s.
  - aligned_open: YOLO awake + no measured closure and EAR >= 0.20.
  - mixed: other valid but incompatible or incomplete combinations.
  - unknown: missing face, missing/ambiguous detection, invalid data,
    request failure, or expired paired evidence.
- Repeated aligned-closure samples count an experimental agreement run.
  No claim is made that the run represents validated fatigue.
- MAR and approximate pose remain supporting observations, not fatigue
  diagnoses. There is no unvalidated weighted probability and no additional
  audio warning, network relay or vehicle actuation. The desktop warning
  policy is unchanged. No pictures are stored; only memory-local frames are
  sent to the loopback-only YOLO service.

The sample timing, confidence threshold (0.50), closure threshold, and
face association are experimental choices and not validated thresholds.

## Tests and limitations

24 tests passed (9 Phase 6 geometry and temporal tests + 15 fusion and
loopback-client tests). Tests cover conflicting detections, stale evidence,
invalid data, single-flight backpressure, discarded responses and the
multipart HTTP request to a fake local YOLO server. Source compilation
passed. The user reported the Phase 6 webcam preview works. Actual paired
inference, throughput, face-to-box association rate and camera UI have not
yet been tested on the target Windows laptop.

Next: record consented, labeled stationary examples and compare detection
coverage, latency, confusion matrices and false/missed events across YOLO,
facial features, and the fusion baseline. Only then tune the model and
integrate its experimental evidence view into the main desktop cockpit.
