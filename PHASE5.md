# Phase 5 — DriveSense research cockpit

For the newer single-window desktop app, continuous audible warnings and 3D radar, see [DESKTOP.md](DESKTOP.md). The instructions below remain the manual browser fallback.

The dashboard connects the existing CPU fatigue and voice APIs, together with
the synthetic proximity service, in one local browser application. It does not
introduce another model, external API, framework, Docker, or Redis.

## Run on Windows (three terminals)

From your repository root, fetch the new files first:

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
```

If Git reports conflicts or uncommitted changes, stop and inspect them rather
than discarding anything. Close any old webcam or microphone test clients
before opening the dashboard.

**Terminal 1 — fatigue model (port 8001)**

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance\yolo-model-server"
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8001
```

**Terminal 2 — voice model (port 8002)**

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance\voice-command-server"
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8002
```

Use the existing Python virtual environments and trained artifacts from
Phases 1–3. If a service is already running on its expected port, keep it
running; do not start a second copy. The first audio command can take longer
if Whisper needs to initialize.

**Terminal 3 — local dashboard and geolocation simulation**

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance\geolocation-server"
npm.cmd ci
npm.cmd test
npm.cmd run test:dashboard
npm.cmd audit
npm.cmd run dashboard
```

Keep all three terminals running. Stop the older standalone geolocation demo
if desired: the dashboard runs its own independent instance of the same
Phase 4 service, so port 3001 is not needed.

Open **http://127.0.0.1:5173/** in Chrome or Edge on the laptop. The service
availability should show 3 / 3 once both Python models are healthy.
If 5173 is already occupied, stop the other application using that port.

## Verify each module separately

1. Start the camera using the button and allow camera access in the browser.
   Test while stationary. The preview and model boxes are displayed locally.
   The server's temporal monitoring endpoint, not browser guesses, provides
   the observed state and consecutive observation count. Stop the camera
   when finished. Missing or stale evidence becomes unknown, never
   automatically awake.
2. In the voice panel, click a suggested command then Send. Confirm that the
   actual voice API returns an intent and a score. Then use Record to capture
   five seconds of speech. Browser audio is converted to mono PCM WAV and
   submitted to the existing Whisper endpoint. Cancel can stop recording.
   All recognized commands remain display-only; nothing is executed.
3. Connect the proximity simulation, then send a test event. B (100 m east)
   and C (450 m northwest) should receive notifications; D (800 m northeast)
   should not. The activity log and receipt counter reflect actual Socket.IO
   callbacks, rather than a hardcoded animation. Disconnect to free the
   four synthetic connections. Repeated events within the server cooldown
   are rejected.
4. Optionally, while simulation is connected, enable **Relay detected demo
   events** to forward a genuine temporal model event ID to the simulated
   source socket. This is off by default. No real driver locations, vehicle
   actions or road testing are supported.

## Test coverage and limitations

The dashboard uses a loopback-only Node gateway, fixed/allowlisted Python
API routes, bounded request sizes, and same-origin request checks. It reuses
the existing geolocation service and installs no new runtime dependencies.
The fifteen core geolocation tests and six additional gateway tests exercise
routing, static assets, request validation, unavailable upstream handling
and actual four-client Socket.IO notification delivery. Upstream Python
services are mocked in gateway tests; real models must be checked on the
user's laptop. A browser smoke test uses simulated camera and audio devices
and stubbed model responses. This is not a validation of model accuracy or
real-world safety.

Camera and audio are opt-in and kept in memory by the dashboard. The
gateway does not log or persist media, and session activity stays in browser
memory (cleared by reload). Python ML services may use local model caches and
the operating system/browser may retain normal diagnostics. The dashboard
is not an authentication or production privacy system. Keep it at the local
loopback address, do not publish it or use it while driving.
