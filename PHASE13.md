# Phase 13 — Multimodal evidence fusion and adaptive warning

The research cockpit now places a synchronized evidence and warning-context panel immediately below the original monitoring controls. The panel combines the existing YOLO observation, paired eye-aspect-ratio (EAR) measurement, and the calibrated orientation state from that exact same frame when available. No new model, dependency, generated audio, Docker, Redis, or GPU is required.

The original three-consecutive-drowsy fatigue trigger, mute/volume controls, synthetic proximity relay, and digital twin remain unchanged. Adaptive cadence is an explicit stationary demonstration option and is off by default, including after each monitoring session stops.

## Update and run (Windows)

Close the old app and individually started local services. Open PowerShell in your project directory.

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd geolocation-server
npm.cmd run test:fusion
npm.cmd run test:dashboard
cd ..\desktop
npm.cmd start
```

Use the existing Python environments and installed Node dependencies.

## Stationary demonstration checklist

1. Start monitoring. Verify that the existing vision and facial-feature services are online.
2. Immediately below the sound controls, locate **Intelligent warning context**. The three lanes show the model observation, paired EAR, and paired orientation context. Head orientation remains optional; calibrate it in the Fusion section if desired.
3. Inspect the panel while using stationary test observations. Depending on the model outputs, it may show no fresh pair, open-eye agreement, mixed evidence, closure agreement, or an existing sustained-drowsiness warning.
4. Check **Enable adaptive chime cadence for this session** if you wish to test the experiment. An active original fatigue warning normally schedules the existing chime every three seconds; the opted-in mode may use two seconds when fresh same-frame eye-closure agreement is present. Disagreement or expired/unavailable paired evidence restores the standard cadence. Orientation alone never triggers or accelerates audio.
5. Disable facial analysis or turn off adaptive cadence during a stationary warning demonstration; the original warning continues while its original evidence remains fresh. Test mute/unmute and volume. Stop monitoring to confirm that audio, the evidence panel and the opt-in reset.
6. Open **Analytics**, select **Evidence fusion**, inspect intervals and download Summary CSV/Timeline CSV after stopping. Save the summary explicitly if you want it retained.

Actual label predictions depend on the checkpoint, lighting, camera and sampling performance. Do not try to force a positive model result. If the CPU cannot produce fresh same-frame comparisons, the correct behavior is baseline-only operation rather than a fabricated agreement.

## Evidence and decision rules

| Current evidence | Display / action |
|---|---|
| No usable fresh model result | Unknown; no new fusion-derived warning |
| Fresh YOLO result without an eligible exact pair | Single-source observation; original fatigue trigger only |
| Valid exact pair, model and measured closure disagree | Mixed evidence; original warning unchanged |
| YOLO awake with open-eye measurement | Open-eye agreement, not an assurance of safety |
| YOLO drowsy with sustained sampled closure | Closure agreement; original trigger still required |
| Existing fatigue warning plus eligible closure agreement | Corroborated warning; optional 2-second chime cadence |
| Paired sustained head-orientation deviation | Context only; no independent audio or relay trigger |

A joined comparison is derived from the actual JPEG reused by the two inference paths, not from nearby timestamps alone. The existing Phase 7/8 association check requires one valid detection associated with the landmark face; Phase 13 additionally requires a matching returned state, confidence at least 0.6, valid scalar EAR/closure values, feature epoch and tracker continuity, and both the model age and exact frame age at most 2.5 seconds. The reference-generation check prevents reusing pose context after calibration reset/replacement. Live feature loss or stale results invalidate the join. A pose classification is attached only to the same categorized facial sample, never to a different frame.

The baseline policy still checks its original freshness limit of 10 seconds and three consecutive drowsy observations. The adaptive cadence is exactly 2000 ms versus 3000 ms standard, measured between scheduled chimes; it does not increase volume, add an audio asset, bypass mute, suppress the baseline alert or change its activation/clear rules. The existing 1.4-second local chime is reused. Only valid corroborated warnings can request the shorter interval. If comparison quality drops, the next interval is based on the last scheduled chime using the standard cadence. No new vehicle or location action is introduced.

All thresholds and timing settings are experimental engineering choices. The facial geometry and YOLO prediction are related signals captured by the same camera, not independent calibrated sensors. Agreement is not ground truth, confidence calibration, a probability of fatigue, a safety score, or evidence of real-world detection accuracy. Head orientation is not eye gaze or driver attention.

## Research exports and compatibility

Schema v3 adds mutually exclusive fusion sample counts: fusionUnknown, fusionBaseline, fusionMixed, fusionOpen and fusionClosure. The decision at receipt of each returned YOLO result is counted just once; polling, transitions, repeated DOM updates and expired displays do not manufacture additional samples.

Additional fields:

- fusionOrientationContext: exact-pair observations with sustained reference-pose deviation; a subset of the three joined categories.
- adaptiveChimes: automatic chimes scheduled under the adaptive option, a subset of total warningCycles. A scheduled chime is not evidence that a human heard it.
- fusion_supported: distinguishes Phase 13-capable sessions from older sessions.

The old local history file and browser key are unchanged. Versions 1 and 2 migrate on read without overwriting their original files until an explicit save. Their original observation/orientation values are retained and unavailable fusion fields display as missing and export blank. Version 3 summaries persist only aggregate counts and timing statistics; no raw images, head pose, reference matrices, individual landmarks, recordings, transcripts or real locations are stored by this module.

## Validation

- Focused fusion suite: 24 passed.
- Full dashboard suite: 86 passed (68 previous + 18 new), with no failures.
- Deterministic tests cover exact-frame agreement, mixed and missing signals, age/continuity invalidation, calibration generation, bounded cadence, actual loop/alert hooks with fixtures, export compatibility, old history migration, and gateway routes.
- The existing optional browser smoke test includes the adaptive controls; the development environment has no runnable Chromium executable. Live Electron layout, target-machine model throughput, and audible playback require stationary verification on Windows.

Do not run or rely on this academic prototype while driving. It is not an automotive safety product, validated driver monitoring system or substitute for safe driving practices.
