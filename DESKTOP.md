# DriveSense Desktop — continuous cockpit monitoring

**Phase 8 update:** See [PHASE8.md](PHASE8.md) for the new optional facial intelligence lab. The launcher also starts the Phase 6 landmark environment on port 8003; the existing YOLO alert logic remains independent. Four service status indicators are shown.

Phase 5 enhancement: a distinct light cobalt / graphite cockpit with an
orange sustained-drowsiness warning, real desktop window, projected 3D
proximity scene, automatic sound, one-session controls and CSV event export.

## First install (Windows PowerShell)

Close the previous browser dashboard and any old camera/microphone clients.
The existing Python services may remain open. In your repository root:

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd desktop
npm.cmd ci
npm.cmd test
npm.cmd audit
npm.cmd start
```

The first Electron launch may download its desktop runtime. This is a local
source-based desktop program, not yet a packaged Windows installer.
The launcher creates its own loopback-only dashboard on a free port and opens
a dedicated window without browser tabs. It starts both Python services from
their existing virtual environments, or reuses already-running verified
DriveSense APIs. It closes only the Python processes it started; existing
services are not terminated. If a model virtual environment or artifact is
missing, follow the corresponding setup in PHASE1.md or PHASE3.md. The
dashboard shows unavailable services while models load or if startup fails.

The existing `geolocation-server/node_modules` installation from Phase 4/5
is required. If it is missing or outdated, run `npm.cmd ci` in that folder.

On subsequent launches, double-click `Start-DriveSense.cmd` in the project
root, or run `npm.cmd start` inside desktop. No three-terminal setup required.
A normal browser fallback remains available with `npm.cmd run dashboard`
inside geolocation-server, with the Python services started manually.

## Continuous audible warning

1. Click **Test sound** once to check that an audible tone is available.
   Adjust the volume slider. The browser/desktop may require one user
   interaction to initialize audio.
2. Click **Start monitoring** and grant camera permission. Use only while
   stationary; do not intentionally make yourself drowsy for a test.
3. The existing YOLO temporal API provides fresh state and consecutive
   observation count. After three successive drowsy observations, the
   cockpit changes its warning presentation and requests a short warning chime.
4. While fresh drowsy observations continue to meet the threshold, the
   generated warning sound repeats every three seconds without another button press or model
   event ID. A fresh awake/unknown state, expired evidence or Stop clears
   the warning and stops queued tones. Stale evidence (over ten seconds)
   is explicitly unknown. Mute affects only sound, not visible warning.
5. The warning-cycle counter measures requested audio cycles, not whether
   a human heard them. Audio volume depends on hardware and OS settings;
   the application cannot guarantee notification or attention. Camera and
   microphone are opt-in, and voice collection is on demand. Voice
   recognition can be affected by sound from speakers.

The new alert policy is independent of the existing backend's network
event cooldown. Network events are still deduplicated and rate limited.
No automatic vehicle action, braking, steering or real driver notification
is implemented. This is not safe or validated for use while driving.

## 3D proximity and session records

The 3D renderer projects a synthetic XYZ surface and stylized vehicle meshes
onto a canvas. The range ring and vehicle positions are derived from the
same simulated distances and bearings as the Socket.IO sessions; icon
sizes are illustrative. Top view and Orbit switch perspective. Orbit is
disabled when reduced-motion is requested; the sweep is inactive while
disconnected. Received synthetic alerts highlight matched vehicles.
Connect simulation once, optionally enable the auto-relay checkbox, and
actual model temporal events can flow to the four represented test
sessions. The manual Test event is optional for verifying routing.

The event timeline is held in memory, limited to 60 entries. Export CSV
downloads the current log only when requested. There are no raw image,
audio or location uploads in the export.

## Validation

- Geolocation core: 15 tests passed.
- Dashboard/gateway and sound policy: 12 tests passed.
- Desktop process launcher: 4 tests passed.
- Browser smoke test: simulated camera, mocked Python services, true
  Socket.IO connections, repeated sound-cycle scheduling, mute/stop,
  microphone WAV capture, 3D view toggle and export verified.
- The Electron dependency audit reported zero known vulnerabilities at
  implementation time. This is not a security certification.

The generated warning audio was decoded and peak/RMS checked; physical playback could not be heard in this environment. Electron runtime installation succeeded, but the native window could not be launched in this restricted environment. Physical audio, Windows native media dialogs, actual trained models and
Windows startup are still to be verified on the user's laptop. The local
desktop shell is not a standalone installer. Keep both services local.

## Possible further research extensions (not implemented)

1. Eye aspect ratio / eye closure metrics, blink frequency, yawning and
   head-pose features as complementary observations, calibrated on a
   documented consented dataset and evaluated against ground truth.
2. Temporal sensor fusion with distinct missing/uncertain states and
   measured false-positive / false-negative performance.
3. Replayable, consented offline test recordings with annotated
   events, latency distributions and reproducible model comparisons.
4. Optional privacy-preserving synthetic network benchmarks for latency,
   delivery, connection loss and duplicate handling.
5. Native installer, local configuration, accessibility and explicit
   privacy controls after testing on the target Windows hardware.
