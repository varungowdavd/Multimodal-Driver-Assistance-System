# DriveSense — Multimodal Driver Assistance System

An academic research prototype integrating camera-based fatigue detection, voice-command understanding, and nearby-driver notifications. The design is based on the original BMS College of Engineering AI & Data Science Phase 2 group project, and the initial repository contains services and research notebooks from that team. This is not a finished or certified driver assistance system.

**Development status:** Phase 8 — integrated desktop facial intelligence lab, alongside the Phase 5.1 desktop cockpit with automatic audible warnings and 3D proximity simulation. The dashboard connects the fatigue, voice and synthetic proximity services through a loopback-only gateway. The user confirmed the fatigue checkpoint loads and a webcam demo runs on CPU. A 24-example held-out command evaluation scored 22/24, and one local microphone test correctly interpreted an air-conditioning command in 907.78 ms of reported processing time. These are preliminary observations, not representative driving-performance measurements. The synthetic geolocation demo passed 15 unit tests and a live four-client Socket.IO test, including on the user's laptop. The desktop redesign passed 31 geolocation, gateway, alert-policy and launcher tests, plus a browser smoke test with mock Python services and simulated media. Electron installed, but the Windows window and physical warning playback still need target-laptop validation. Integrated inference with real models remains to be validated on the user's laptop.

## Desktop quick start

The new **facial intelligence lab** includes live facial ratios, sampled counts, a rolling trend and paired-evidence explanations. See [Phase 8 instructions](PHASE8.md).

See [DESKTOP.md](DESKTOP.md) for the local Electron app, one-session monitoring, repeating warning sound and 3D radar. After the one-time installation, launch `Start-DriveSense.cmd` in the repository root.

## Two-device Wi-Fi proximity test

See [LAN-TEST.md](LAN-TEST.md) for the separate temporary join-code room on a trusted private Wi-Fi network. It tests synthetic positions and receiving-browser acknowledgements without exposing the desktop or model APIs. No live GPS or automatic cockpit-to-LAN alert integration is included.

## Architecture (local prototype)

```mermaid
flowchart LR
    Camera[Camera] --> YOLO[Fatigue inference API]
    YOLO --> State[Temporal fatigue event logic]
    Mic[Microphone] --> Whisper[Speech transcription]
    Whisper --> Intent[Command intent classifier]
    GPS[Synthetic locations] --> Geo[Proximity service]
    State --> UI
    UI -->|Optional synthetic event relay| Geo
    Geo --> Notice[Local demo notification]
    Intent --> UI[Demo application]
    Notice --> UI
```

## Repository audit

| Component | Status |
|---|---|
| `yolo-model-server/` | Existing detection API and best.pt checkpoint; Phase 1 improves CPU setup, input validation, health reporting and automated API tests. Phase 2 adds temporal monitoring and a stationary webcam client; user reported successful stationary webcam operation; real-world accuracy is not established. |
| `Voice Command Research/` | Original exploratory notebooks retained for provenance. |
| `voice-command-server/` | New CPU Whisper/embedding/logistic-regression service, training data, training/evaluation script, microphone client and offline API tests. Local training and one microphone demonstration succeeded. |
| `geolocation-server/` | Inherited Express, Socket.IO and Redis Geo service is retained unchanged. Phase 4 adds an independent loopback-only, in-memory simulation with socket-bound identities, consent flags, validation, stale-location expiry and proximity/cooldown checks. |
| `driver-monitoring/` | Phase 6A experimental local facial geometry and temporal events, isolated MediaPipe environment; nine Phase 6 unit tests passed and the user reported the webcam preview works; Phase 7 adds paired YOLO/landmark evidence with 15 additional tests, target-laptop paired validation pending. See [Phase 7A instructions](PHASE7.md). See [Phase 6A instructions](PHASE6.md). |
| Mobile application | React Native client is described in the presentation but absent from the repository. |
| Integration | Phase 5.1 implements a native desktop window, responsive browser fallback, continuous camera monitoring with repeating audible warnings, a projected 3D synthetic proximity scene, microphone opt-in, optional simulated event relay, service health and session activity. Browser and gateway tests passed with mocked Python inference; real-model integrated validation is pending. |

## Incremental roadmap

1. **Fatigue inference baseline:** CPU runtime, trusted checkpoint, API contract, real sample images and model-class inspection. See [Phase 1 instructions](PHASE1.md).
2. **Temporal monitoring:** implemented scoped, timestamped sequences, unknown states, consecutive detections, cooldown and reset. See [Phase 2 instructions](PHASE2.md); confirm actual labels before running the demo.
3. **Voice command service:** implemented as a separate FastAPI service with [Phase 3 setup](PHASE3.md); train and validate the actual local models before integration.
4. **Geolocation simulation:** implemented a standalone local Socket.IO service using synthetic coordinates and a 500 m Haversine filter, with 15 unit tests and a four-client live demo. See [Phase 4 instructions](PHASE4.md). Original Redis code is unchanged; real GPS and identity verification are out of scope.
5. **Integrated client:** implemented a local Electron desktop cockpit and browser fallback. See [Desktop setup and continuous monitoring](DESKTOP.md), or [Phase 5 instructions](PHASE5.md) for the manual three-terminal setup. No mobile native client is included.
6. **Facial feature research:** standalone EAR, MAR, time-based candidate events and approximate face orientation. See [Phase 6A instructions](PHASE6.md). Phase 7A adds a synchronized, experimental YOLO/landmark agreement baseline; see [Phase 7A instructions](PHASE7.md). No calibrated fatigue safety classifier is implemented.
7. **Desktop feature integration:** [Phase 8](PHASE8.md) adds facial features and paired evidence without changing the baseline warning policy. Automated integration checks passed with mocked inference; Windows visual and real-model validation remain pending.
8. **Vehicle digital twin:** [Phase 9](PHASE9.md) introduces an interactive, procedurally rendered 3D vehicle with simulated AC, silent media, independent media volume, voice-controlled doors and headlights, and existing voice-intent integration. No real vehicle actuation.
9. **Multilingual voice intelligence:** [Phase 10](PHASE10.md) adds selectable English, Kannada and Hindi original-language Whisper transcription, native-script and Romanized command aliases, localized text responses, and a local command catalog for the 14 simulated vehicle actions. Real microphone accuracy on the target laptop still requires validation.
10. **Driver safety analytics:** [Phase 11](PHASE11.md) adds live aggregate session measurements, three interactive charts, opt-in local session history, and summary/timeline CSV export. Counts describe experimental observations, not actual safety or fatigue duration.
11. **Driver distraction research:** [Phase 12](PHASE12.md) adds consented reference-pose calibration, continuous orientation-deviation evidence, duration tracking, visual research cues, and aggregate analytics/CSV fields. Head orientation is not gaze, distraction diagnosis, or road attention.
12. **Multimodal evidence fusion and adaptive warning:** [Phase 13](PHASE13.md) combines fresh, associated same-frame YOLO/eye-closure evidence with calibrated head-orientation context and adds an optional bounded chime cadence for corroborated warnings. The original warning trigger and synthetic relay are preserved.
13. **Integrated validation and CPU-efficient presentation:** [Phase 14](PHASE14.md) adds a cross-platform offline validation runner, guarded desktop startup, view-aware radar/twin animation, and an integrated loopback fixture test.
14. **Final documentation and research validation:** architecture, data/model provenance, measured latency and confusion matrices on a properly documented dataset. Review privacy and security before any hosted deployment.

## Development constraints

Local CPU-first Windows setup; Docker, Redis and a dedicated GPU are not prerequisites for Phases 1–5. No automatic vehicle actuation. Use only stationary test clips/images and synthetic location data. Do not use this academic prototype while driving, as a collision-warning system, or as a replacement for safe driving practices. Model outputs and proximity matches are not assurances of safety.

## Credits and permissions

Original design and inherited code: the BMS College of Engineering Phase 2 academic project team. Preserve the original authors' attribution and verify permission to distribute teammate code, model checkpoints and training data before publication. Add the original repositories and their license/attribution details with the team's agreement. This branch does not add a software license or assert ownership of inherited assets.
