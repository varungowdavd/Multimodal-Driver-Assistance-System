# DriveSense — Multimodal Driver Assistance System

An academic research prototype integrating camera-based fatigue detection, voice-command understanding, and nearby-driver notifications. The design is based on the original BMS College of Engineering AI & Data Science Phase 2 group project, and the initial repository contains services and research notebooks from that team. This is not a finished or certified driver assistance system.

**Development status:** Phase 3 — standalone speech and command intelligence. Local model training and live speech validation are pending. The fatigue checkpoint was confirmed loaded on the user's laptop; accuracy is not established.

## Architecture (target design)

```mermaid
flowchart LR
    Camera[Camera] --> YOLO[Fatigue inference API]
    YOLO --> State[Temporal fatigue event logic]
    Mic[Microphone] --> Whisper[Speech transcription]
    Whisper --> Intent[Command intent classifier]
    GPS[Location with consent] --> Geo[Proximity service]
    State --> Geo
    Geo --> Notice[Local demo notification]
    Intent --> UI[Demo application]
    Notice --> UI
```

## Repository audit

| Component | Status |
|---|---|
| `yolo-model-server/` | Existing detection API and best.pt checkpoint; Phase 1 improves CPU setup, input validation, health reporting and automated API tests. Phase 2 adds temporal monitoring and a stationary webcam client; real YOLO output not independently verified. |
| `Voice Command Research/` | Original exploratory notebooks retained for provenance. |
| `voice-command-server/` | New CPU Whisper/embedding/logistic-regression service, training data, training/evaluation script, microphone client and offline API tests. |
| `geolocation-server/` | Existing Express, Socket.IO and Redis Geo service. Identity binding, validation, stale-location expiry and notification authorization require review. |
| Mobile application | React Native client is described in the presentation but absent from the repository. |
| Integration | Not yet verified end to end. Phase 2 implements the three-consecutive-observation demo rule with explicit label mappings. GPS integration is pending. |

## Incremental roadmap

1. **Fatigue inference baseline:** CPU runtime, trusted checkpoint, API contract, real sample images and model-class inspection. See [Phase 1 instructions](PHASE1.md).
2. **Temporal monitoring:** implemented scoped, timestamped sequences, unknown states, consecutive detections, cooldown and reset. See [Phase 2 instructions](PHASE2.md); confirm actual labels before running the demo.
3. **Voice command service:** implemented as a separate FastAPI service with [Phase 3 setup](PHASE3.md); train and validate the actual local models before integration.
4. **Geolocation service:** explicit consent, synthetic location sessions, validation, expiration, proximity tests and access controls. Support an intentional local demo mode without Redis; retain Redis-based adapter when tested.
5. **Integrated client:** first a desktop/browser demo for a stationary test, then React Native mobile app if appropriate. Demonstrate camera, commands and synthetic notifications.
6. **Validation:** cross-module tests, data/model provenance, measured latency and confusion matrices on a properly documented dataset. Review privacy and security before any hosted deployment.

## Development constraints

Local CPU-first Windows setup; Docker, Redis and a dedicated GPU are not prerequisites for Phases 1–3. No automatic vehicle actuation. Use only stationary test clips/images and synthetic location data. Do not use this academic prototype while driving, as a collision-warning system, or as a replacement for safe driving practices. Model outputs and proximity matches are not assurances of safety.

## Credits and permissions

Original design and inherited code: the BMS College of Engineering Phase 2 academic project team. Preserve the original authors' attribution and verify permission to distribute teammate code, model checkpoints and training data before publication. Add the original repositories and their license/attribution details with the team's agreement. This branch does not add a software license or assert ownership of inherited assets.
