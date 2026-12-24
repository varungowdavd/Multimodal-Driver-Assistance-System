# Phase 9 — Interactive vehicle digital twin (studio revision)

DriveSense includes an original stylized sports-coupe simulation with
curved body panels, depth-tested 3D geometry, metallic lighting, animated
door hinges, alloy wheels, headlights and an upholstered cabin cutaway.
WebGL is preferred; an equivalent Canvas renderer is available as a
lower-performance fallback. No additional packages, downloaded car
assets or new model training are needed.

## Run on the Windows laptop

Close all existing DriveSense desktop windows and old manually launched
voice/dashboard processes so the restarted application loads the new
Python and JavaScript code. In PowerShell at the project root:

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd voice-command-server
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
cd ..\geolocation-server
npm.cmd run test:dashboard
cd ..\desktop
npm.cmd start
```

Use the existing environments and desktop dependencies. If local changes
would be overwritten, preserve them and resolve the checkout before
pulling; do not force-pull or reset. Existing intent classifier artifacts
remain valid: no retraining is needed.

## Try the vehicle studio

Open **Vehicle**. Drag the scene, use arrow rotation buttons, **Orbit**,
**Cabin cutaway**, or **Reset view**. Try manual controls even without a
microphone. **Reset states** restores the initial simulated state.

When the voice server is healthy, press a command in the vehicle panel,
type it in the voice section, or record one command with the microphone.
Voice results for the new commands display **Exact** rather than a
fabricated model probability. Headlight and door commands use a precise
English command grammar before the existing embedding classifier.
The model label set is unchanged. Unsupported light/door instructions
are rejected rather than being mapped to unrelated AC/media intents.

| Example command | Intent |
| --- | --- |
| Light on / turn on headlights | lights_on |
| Light off / turn off headlights | lights_off |
| Open left door | left_door_open |
| Left door close / close left door | left_door_close |
| Open right door | right_door_open |
| Right door close / close right door | right_door_close |
| Open both doors | all_doors_open |
| Close both doors | all_doors_close |
| Turn on/off AC | air_conditioning_on / air_conditioning_off |
| Play/pause music | play_music / pause_music |
| Increase/decrease volume | volume_up / volume_down |

Use one instruction at a time. Negated or compound commands are rejected;
repeat the intended action separately. Already satisfied commands are
idempotent. The viewport turns toward the chosen door or headlights
automatically and opens the cabin cutaway for AC/media commands.
The media level is independent of the fatigue warning. Music is a silent
simulation. State is in-memory and resets on reload.

## Validation

- 18 Python voice unit/API tests (synthetic transcriptions and embedding
  vectors): command grammar, old artifact compatibility, negation,
  ambiguity, API validation and audio routing.
- 30 dashboard tests: intent/state transitions, static gateway, render
  buffer layout, isolated door rigs, geometry, mocked WebGL calls,
  and previous fatigue/proximity/fusion behavior.
- Compiled and linked the actual graphics shaders with OpenGL ES 2.0
  and rendered exterior, open left door and cabin scenes locally.
- Windows Electron visual layout, microphone transcription on the laptop,
  real model behavior, and achievable frame rate are not yet validated.
  The browser automatically uses Canvas if WebGL is unavailable.
  Reduced-motion settings disable orbit and snap moving doors.
  Mesh uploads are cached during orbit and door motion; animation pauses
  outside the viewport.

## Safety and scope

Stationary research demo only: no CAN bus, actual vehicle actuation,
music transmission, real GPS or new network exposure. The deferred LAN
testing remains independent of the studio revision.
