# Phase 1 — Fatigue detection API

Goal: reproduce existing YOLO inference on the user's Windows laptop and establish a reliable API boundary before adding fatigue-event logic. No other modules are required yet.

## Step 1. Repository and checkpoint

Use the existing local project repository. Do not delete the original source. Switch to the development branch only after checking that any local changes have been saved. The existing tracked `yolo-model-server/best.pt` is about 19 MB in GitHub. Check that it is present, and confirm the teammate trained/provided it and has authorized its use. PyTorch checkpoints can execute code during loading: never load an unknown checkpoint or bypass loading safeguards. Do not substitute generic COCO weights for fatigue detection.

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance"
git status --short
git fetch origin
git switch -c drivesense-development --track origin/drivesense-development
cd yolo-model-server
Get-Item best.pt | Select-Object Name,Length
```

If the development branch already exists locally, use `git switch drivesense-development` and `git pull --ff-only`. Stop if the working tree has changes, and preserve them before switching.

## Step 2. CPU setup (Python 3.10)

Use a fresh environment separate from your other projects. Do not install the inherited Linux/CUDA requirements.txt wholesale on Windows.

```powershell
py -3.10 -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install torch==2.9.1 torchvision==0.24.1 --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r requirements-local.txt
python -m pip check
```

CPU wheel versions match the original project's PyTorch and torchvision pins. See https://pytorch.org/get-started/previous-versions/ for reference.

## Step 3. Unit/API smoke tests

```powershell
python -m unittest discover -s tests -v
```

Expected: 11 tests on the Phase 1 revision, or 23 with Phase 2 installed, OK. These tests use a synthetic predictor and do not prove model accuracy or checkpoint compatibility. Tests intentionally exercise missing-model and inference-error scenarios, so log messages from these tests are expected.

## Step 4. Run the actual checkpoint

```powershell
python -m uvicorn app:app --host 127.0.0.1 --port 8001
```

Port 8001 avoids conflicting with UniCog AI. The model is loaded once during startup using the file next to app.py (or the trusted path in DRIVESENSE_MODEL_PATH). If loading fails, health and prediction return HTTP 503. The backend deliberately does not download a replacement checkpoint.

In another terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:8001/health | ConvertTo-Json -Depth 5
```

Expected: `status: healthy`, `device: cpu`, plus the checkpoint's actual classes. Send the output to identify which class labels may be used in the next phase; do not assume label IDs or names in advance.

## Step 5. Test a stationary sample

Open http://127.0.0.1:8001/docs. Expand POST /predict, select Try it out, upload a valid JPEG/PNG/WebP stationary test image you have permission to use, and select Execute.

Check the returned detections, confidence, bounding box, image dimensions and reported inference time. A result with an empty detections list means no detection, not an alert or proof that the driver is awake. Repeat with different stationary examples. Do not share real driver images without consent.

## Exit criteria

- Dependencies install and pip check passes.
- Unit/API smoke tests pass.
- The checkpoint loads, actual labels are documented, and at least one real stationary-image prediction works.
- No detection is distinguished from an awake classification.
- Record measured output rather than claiming accuracy from unit tests.

The three-consecutive-drowsy-event rule is implemented in Phase 2; actual label mapping must still be verified before a real demo. No permission, safety or performance guarantees are implied.
