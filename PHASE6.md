# Phase 6A — Facial feature monitoring

This is a standalone, CPU-oriented research preview. It does not modify
the working YOLO service or the desktop warning policy. It is not a safety
classifier, clinical measurement, or system for use while driving.

## Windows setup

From the project root (close DriveSense's camera and other camera clients):

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd driver-monitoring
py -3.10 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip check
New-Item -ItemType Directory -Force models
Invoke-WebRequest -Uri "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" -OutFile "models\face_landmarker.task"
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe webcam_demo.py --check
.\.venv\Scripts\python.exe webcam_demo.py
```

The task bundle URL is used by the official Google MediaPipe samples.
The model remains local and is ignored by Git; retain its source and
license/model-card details before redistribution. The separate environment
pins MediaPipe 0.10.21, NumPy 1.26.4 and OpenCV contrib 4.11.0.86 to
avoid upgrading/downgrading the existing YOLO environment.
Use 64-bit Python 3.10, not the machine's newer default Python.
No PowerShell activation is required.

## What the preview measures

- Eye aspect ratio (EAR): average of two eye opening-to-width ratios.
- Mouth aspect ratio (MAR): inner lip separation relative to mouth width.
- Estimated time below/above experimental eye/mouth thresholds.
- Completed blink candidates and sustained mouth-opening candidates in
  the last 60 seconds. Speaking and other expressions can resemble yawns;
  the counts are not confirmed yawns or clinical measures.
- Approximate canonical-face orientation (X/Y/Z rotation) from the
  MediaPipe face transformation matrix; not gaze or road-relative pose.
- Unknown state if a usable single face is unavailable, landmarks leave
  the frame, or required feature geometry is degenerate. Missing evidence
  and long timing gaps break continuous-event candidates.

The thresholds (.20 EAR, .45 MAR, .08–.5 s blink candidate, >=1 s
mouth-opening candidate) are demonstration values only. They need
calibration and validation before being used in a classifier. Numeric
features may vary with lighting, glasses, pose, camera or individual.
The preview is read-only, processes frames locally and does not save them,
send alerts or command a vehicle. Press Q or Esc to close it.

## Validation and next step

Nine geometry and temporal-logic unit tests passed on synthetic fixtures
in the development environment. Python source compilation passed.
MediaPipe model initialization, live camera, dependency resolution on
Windows, and real-world feature accuracy have not yet been tested there.
Use the setup check first; it loads the model on a blank image without
requesting webcam access. Then run the stationary preview.

Next: verify feature behavior on a consented labeled test set, design a
calibrated temporal fusion pipeline, and integrate the metrics into the
desktop application without adding an independent unsynchronized camera.

References:
- https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker?tab=Python
- https://pypi.org/project/mediapipe/0.10.21/
- https://github.com/google-ai-edge/mediapipe-samples/blob/main/examples/face_landmarker/android/app/download_tasks.gradle
