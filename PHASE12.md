# Phase 12 — Intelligent driver distraction research

DriveSense uses the existing local facial-landmark service to measure how much the observed head orientation differs from an explicitly calibrated reference pose. This adds a continuous, independent visual research cue to the cockpit, not a verified distraction detector.

The existing YOLO fatigue policy, chimes, synthetic proximity relay, facial-pairing experiment, digital twin, and multilingual assistant remain unchanged. No new model, Python package, GPU, or Ollama service is required.

## Update and run

Close the desktop app and any manually started model services. Open PowerShell in the project root.

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd geolocation-server
npm.cmd run test:orientation
npm.cmd run test:dashboard
cd ..\desktop
npm.cmd start
```

Use the existing three local model environments and installed Node dependencies. Verify the facial-feature service is online in the cockpit.

## Stationary demonstration

1. Press **Start monitoring**. Keep facial analysis enabled and stay seated at a fixed camera position.
2. Navigate to **Fusion**, then find **Calibrated head orientation**.
3. Face the camera in a comfortable, stable reference position with one visible face. Click **Calibrate reference** and hold still until **Within reference** appears. The UI shows calibration progress, and may take longer than two seconds if observations are intermittent.
4. In a stationary test only, gently turn your head away from the reference pose while keeping your face visible to the landmarker. The rotation gauge and continuous duration change. A sufficiently large deviation that is continuously observed for two seconds becomes **Sustained deviation**; the Activity log records one candidate event for that episode.
5. Return to the calibrated reference position. The state returns to **Within reference**. A short deviation does not create an event.
6. Remove usable facial evidence (for example, briefly cover the camera while stationary). **Unknown** appears; continuity is broken. After five seconds without usable evidence the reference is discarded and must be calibrated again.
7. Click **Reset reference** to deliberately discard calibration. Changing camera position or subject requires a new reference. The existing face landmarker does not identify or track user identity.
8. Stop monitoring and open **Analytics**. Select **Head orientation** in the chart, then view the numerical table, save the session if desired, and download the two CSVs.

If calibration cannot complete, check the facial-feature service, lighting, a single visible face and sampling cadence; the system will not fabricate evidence from model gaps. This conservative behavior may limit the detector on slow CPUs.

## Algorithm and experimental settings

The feature service emits approximate XYZ Euler angles from the canonical-face transformation. Reconstruct each rotation matrix using Rz Ry Rx. The angular distance between reference A and current B is:

```text
theta = acos(clamp((trace(transpose(A) * B) - 1) / 2, -1, 1))
```

Express theta in degrees. This relative rotation metric handles angular wrap-around and does not assert vehicle-relative pitch/yaw or eye gaze.

| Parameter | Prototype setting |
|---|---|
| Calibration | At least 6 usable samples spanning at least 2 seconds, all within an 8° pairwise angular range; select an observed medoid. |
| Calibration timeout | 15 seconds. Users must deliberately retry rather than silently auto-calibrate. |
| Observation continuity | Consecutive capture timestamps at most 750 ms apart. Duplicate/out-of-order frames ignored. |
| Observation freshness | At most 1.5 seconds old at receipt or on the live UI. |
| Entry | Relative rotation at least 25°. |
| Return | Relative rotation at most 15°; hysteresis prevents rapid toggling. |
| Sustained episode | At least 2 seconds of consecutive deviation samples. Polling never advances observed duration or adds events. |
| Reference loss | More than 5 seconds without usable observation invalidates the reference. |

All settings are illustrative engineering choices, not empirically established driving thresholds. Calibration, missing faces, ambiguous faces, invalid/expired data, service health gaps, and reference resets must not imply neutral attention. Missing observations break temporal continuity. Short interruptions keep the reference but reset the deviation streak; long loss requires recalibration. A new successfully sustained streak after an interruption counts as a new candidate episode.

The state is deliberately separate from fatigue warning logic. No new audio, proximity broadcasting or vehicle actions are triggered by orientation events.

## Session analytics and privacy

Phase 12 extends the Phase 11 summary and timeline schemas to version 2:

- orientationNeutral: observed samples inside the reference range (including hysteresis behavior).
- orientationDeviation: observed samples in a deviation streak, including short candidates.
- orientationUnknown: unusable feature observation attempts while a valid reference is still retained; no polling-generated samples.
- orientationEpisodes: rising edges of sustained deviation.
- orientation_supported: distinguishes Phase 12 capable sessions from Phase 11 legacy reports.

Calibration frames are not counted as classified observations. A failed feature request is an unknown attempted observation if a reference is retained. There is no count during an uncalibrated period. Counts are based on feature sampling, not elapsed time, and are not directly comparable to the independently sampled YOLO classification counts. No orientation events are added to fatigue-event, warning or audio counters.

The existing local history file and browser storage key are retained. Older version-1 records load with their original measurements unchanged and orientation marked unavailable. The chart displays missing data; CSV orientation fields are blank for those records. Saving history explicitly writes the migrated version-2 representation. No raw orientation angles, calibration reference matrices, frames, landmarks, audio, transcripts, or GPS coordinates are persisted by the orientation analytics.

## Validation and limitations

All 18 focused orientation tests and all 68 dashboard tests passed. The new tests cover rotation wraparound, invalid data, calibration stability, missing/expired observations, strict timing, hysteresis, episode rearming, user reset, integration with the real feature-loop code, aggregate exports, and backwards-compatible history. Dashboard tests exercise the gateway and mocked feature responses, not real-road model accuracy. The optional graphical browser smoke test was expanded but the current development container has no runnable Chromium executable. Validate actual Windows Electron layout and real local model behavior with the stationary checklist.

This is an experimental distraction-related head movement signal only. It does not determine attention, eyes-off-road time, phone use, impairment, fatigue diagnosis, or safety. Never rely on or use this demonstration while driving.
