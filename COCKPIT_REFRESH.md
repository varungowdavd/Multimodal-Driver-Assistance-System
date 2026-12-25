# DriveSense cockpit refresh — English hands-free assistant

This update follows Phase 14 and precedes the final research/documentation phase.
It is still a stationary academic simulation. No physical vehicle controls or real
nearby-driver safety notifications are provided.

## Start the updated desktop
Quit DriveSense and any manually started voice server (Ctrl+C in its terminal).
This matters because an old healthy process can be reused by the desktop launcher
but does not contain the new transcription route. Pull the development branch,
then run:

```powershell
node scripts/validate.mjs
cd desktop
npm.cmd start
```

The existing service environments, checkpoints, and package installations are reused.
No new Python or npm packages are required.

## English voice commands
- From Cockpit or Voice assistant, select **Enable hands-free** once per app session
  and allow microphone access. No microphone is accessed before consent.
- Say **"Hey DriveSense, turn on the headlights"** in a single utterance, or say
  **"Hey DriveSense"**, wait for the awake indicator, then speak one command within
  ten seconds. After the command, the assistant waits for the wake phrase again.
- Supported actions include virtual doors, headlights, climate, silent media and
  simulated media volume. The supported-English-command list is informational.
- The microphone remains active across navigation views until disabled or the app is
  closed. The top-bar status and disable button remain available. Stop hands-free mode
  before using the manual English recording or text fallback.
- Low-volume noise and ambient speech may affect recognition. The assistant uses
  bounded speech-like segments (up to seven seconds) and local Whisper transcription,
  not a dedicated always-on wake-word neural network. The first audio request may take
  longer while the local Whisper model loads. Speak after the awake indicator and do
  not speak during processing: audio is not queued during processing.
- No audio is played back, recorded to disk, or sent to an external speech API by
  this application. The transient microphone clips are sent only to the loopback
  voice service. Ordinary speech is not submitted to the intent classifier, unless
  a wake phrase armed one follow-up command. The last accepted/rejected command
  is displayed during a session; the saved analytics history contains aggregates.
- The existing English/Kannada/Hindi research endpoints are preserved in the
  backend, but this cockpit deliberately only sends English.

## Interface
The app has a graphite, copper and ivory palette with a dedicated vehicle
studio, a voice panel with animated listening states, and a persistent monitoring
strip. The sidebar switches between Cockpit, Vision, Proximity, Vehicle, Voice,
Analytics and Activity. The old classifier practice buttons under the digital
twin and the language selector are removed. Existing manual virtual vehicle controls
remain. The radar and procedural vehicle use a coordinated warm palette.
Motion respects the system reduced-motion setting. Navigation does not stop
monitoring, synthetic proximity sessions or the hands-free listener.

## Verification
Executed the existing five-suite validation runner with Node and a shared
Python test interpreter. 185 automated tests passed: 115 gateway/dashboard/LAN,
12 desktop/analytics, 23 fatigue, 31 voice and 4 facial-measurement tests.
The new tests cover English-only requests, wake gating, timeout, silence,
bounded capture, a one-command follow-up, microphone start/stop, late response
cancellation, navigation, and the bounded proxy/transcription endpoint.
They use simulated media/transcription rather than real microphone recordings.
The optional Chromium/Playwright smoke test was updated for navigation and English
commands but not executed here because no usable Chromium executable was installed.

### Target-laptop acceptance (pending)
Verify the updated look and layout at the laptop's native resolution; enable
hands-free and try an unrelated phrase, a wake-only phrase followed by a command,
a combined wake phrase and command, a repeated wake phrase, and disabling the
microphone. Check the visual cabin state and the live warning/vision pages while
switching views. Test only with the laptop stationary.
