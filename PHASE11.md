# Phase 11 — Driver safety analytics

DriveSense records aggregate telemetry during a successful, explicitly started camera monitoring session. The research cockpit provides an interactive session trend, a numerical data table, opt-in saved session history and two CSV exports. Existing fatigue warning policy, facial-feature lab, native-language voice assistant, digital twin and synthetic proximity simulation remain intact.

## Update and run (Windows)

Close any old DriveSense app and manually launched local services. Open PowerShell in the project root:

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd geolocation-server
npm.cmd run test:analytics
npm.cmd run test:dashboard
cd ..\desktop
npm.cmd start
```

Use the existing Python environments and Node dependencies. No additional package, model, Docker, Redis, or GPU is required for this phase.

## Try the workflow

1. Open the desktop cockpit. Verify local service status.
2. With the laptop stationary, press **Start monitoring** once. Grant camera access if requested.
3. Navigate to **Analytics**. Inspect the live sample counts and elapsed time. Select Observations, Warnings, or Inference latency in the chart dropdown. Click a bar/point to inspect its time interval, or open **View chart data**.
4. Optionally issue a voice command or use the synthetic proximity simulation. Only completed results/receipts observed while the camera session is active contribute to these counters. Never test while driving.
5. Press **Stop**. The latest summary remains available in memory until replaced by a new recording or the app closes. Choose **Save session** to retain it on the device. Saving a new session when 20 summaries already exist removes the oldest retained entry.
6. Download **Summary CSV** (one row per selected session) and **Timeline CSV** (one row per time interval). Choose a previously saved session in the session selector to export it again.
7. Close and relaunch the desktop app; check that the saved session appears. Use **Delete saved** or **Clear history** to remove saved summaries. A deleted latest summary may remain temporarily in memory until the next monitoring run.
8. Repeat a stationary session to verify that new counters start at zero and exports use separate session IDs.

## Measurement definitions

| Field | Meaning |
|---|---|
| Duration | Monotonic elapsed time from successful start of the camera/model session to stop, disconnect or failure. |
| Observations | Returned model samples: awake + drowsy + unknown. |
| Unknown | A returned observation that is stale, lacks fresh-state evidence, or is not classified awake/drowsy. No synthetic samples are inserted on idle polls. |
| Failed requests | An inference upload/request error; not a returned observation. |
| Drowsy samples | Drowsy count divided by all returned observations, including unknown. Not a fraction of elapsed time, a clinical measure, or a risk score. |
| Fatigue events | Returned fresh drowsy responses that contain a server event. |
| Warning episodes | Rising edges of the existing sustained-drowsiness visual warning. |
| Automatic chimes | Automatic warning audio sources scheduled successfully. Manual Test sound excluded; this is not proof of audible output. |
| Mean / max inference latency | Reported server inference times (milliseconds) across returned responses with valid measurements. Missing measurements remain blank; network/feature/voice processing time is excluded. |
| Voice results | Accepted/rejected completed voice intent results during the active camera session. |
| Synthetic receipts | Received simulated Socket.IO proximity alert notifications during the active camera session; not real vehicle notifications. |

Timeline intervals start at 30 seconds and are coarsened by powers of two if needed to retain the whole session in at most 120 bins. Empty intervals contain zero event/sample counts and blank latency. The last interval ends at the recorded elapsed time. Counts are aggregated, not individual event records. The chart and CSV use the same bins. Timestamps in the summary are UTC.

## Storage and privacy

The desktop app uses a narrow context-isolated IPC bridge to a validated aggregate JSON store under Electron's OS-specific user data directory (`research/analytics-v1.json`). The app retains the existing ephemeral loopback port and in-memory browser partition. The browser fallback uses localStorage for its own origin (e.g. localhost:5173); changing the address or browser profile changes access to that history. Browser and desktop histories are separate.

No persistent history is written without the user clicking Save session. The store retains at most 20 completed summaries. Saved fields are reconstructed from a fixed schema and contain only generated session IDs, UTC start times, durations, termination reasons, counts, and inference timings. No camera images, audio, individual facial measurements, transcripts, real coordinates, or driver identity are saved by this analytics module. Local histories and exported CSVs are not encrypted; treat them as private research data and delete or protect them appropriately. Clearing history does not erase exported copies. Restarting without saving loses the in-memory summary. Existing Activity log is separate and is not part of these aggregate exports.

## Validation

Automated test suite: 51 dashboard tests passed, including 15 analytics tests (8 model/report tests, 3 desktop store tests, 4 gateway/loop/warning/panel integration tests). Tests use deterministic fixtures, fake DOM and mock local responses; they verify the numeric schema, stale/unknown handling, counting, bin merging, export, explicit save/reload/delete, and desktop persistence logic. An extended browser smoke test is included at `geolocation-server/tests/dashboard_browser_smoke.py`, but could not be run in the development container because the Chromium executable was missing. Confirm actual Windows Electron rendering, chart interaction, file downloads, restart persistence and real local model measurements using the checklist above.

This dashboard documents what the experimental system observed. It does not establish real-world accuracy, alert effectiveness, fatigue diagnosis, or road safety. Use stationary, consented tests only.
