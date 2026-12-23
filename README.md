# DriveSense — Multimodal Driver Assistance System

An academic research prototype integrating camera-based fatigue detection, voice-command understanding, and nearby-driver notifications. The design is based on the original BMS College of Engineering AI & Data Science Phase 2 group project, and the initial repository contains services and research notebooks from that team. This is not a finished or certified driver assistance system.

**Development status:** Phase 5 — integrated local research cockpit. The dashboard connects the fatigue, voice and synthetic proximity services through a loopback-only gateway. The user confirmed the fatigue checkpoint loads and a webcam demo runs on CPU. A 24-example held-out command evaluation scored 22/24, and one local microphone test correctly interpreted an air-conditioning command in 907.78 ms of reported processing time. These are preliminary observations, not representative driving-performance measurements. The synthetic geolocation demo passed 15 unit tests and a live four-client Socket.IO test, including on the user's laptop. The integrated dashboard passed six gateway tests and a desktop/mobile browser smoke test with mock Python services and simulated media. Integrated inference with real models remains to be validated on the user's laptop.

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
| Mobile application | React Native client is described in the presentation but absent from the repository. |
| Integration | Phase 5 implements a responsive browser cockpit with real API requests, camera and microphone opt-in, optional simulated fatigue event relay, service health and session activity. Browser and gateway tests passed with mocked Python inference; real-model integrated validation is pending. |

## Incremental roadmap

1. **Fatigue inference baseline:** CPU runtime, trusted checkpoint, API contract, real sample images and model-class inspection. See [Phase 1 instructions](PHASE1.md).
2. **Temporal monitoring:** implemented scoped, timestamped sequences, unknown states, consecutive detections, cooldown and reset. See [Phase 2 instructions](PHASE2.md); confirm actual labels before running the demo.
3. **Voice command service:** implemented as a separate FastAPI service with [Phase 3 setup](PHASE3.md); train and validate the actual local models before integration.
4. **Geolocation simulation:** implemented a standalone local Socket.IO service using synthetic coordinates and a 500 m Haversine filter, with 15 unit tests and a four-client live demo. See [Phase 4 instructions](PHASE4.md). Original Redis code is unchanged; real GPS and identity verification are out of scope.
5. **Integrated client:** implemented the local browser cockpit. See [Phase 5 instructions](PHASE5.md) for the three-terminal setup and end-to-end checks. No mobile native client is included.
6. **Validation:** cross-module tests, data/model provenance, measured latency and confusion matrices on a properly documented dataset. Review privacy and security before any hosted deployment.

## Development constraints

Local CPU-first Windows setup; Docker, Redis and a dedicated GPU are not prerequisites for Phases 1–5. No automatic vehicle actuation. Use only stationary test clips/images and synthetic location data. Do not use this academic prototype while driving, as a collision-warning system, or as a replacement for safe driving practices. Model outputs and proximity matches are not assurances of safety.

## Credits and permissions

Original design and inherited code: the BMS College of Engineering Phase 2 academic project team. Preserve the original authors' attribution and verify permission to distribute teammate code, model checkpoints and training data before publication. Add the original repositories and their license/attribution details with the team's agreement. This branch does not add a software license or assert ownership of inherited assets.
