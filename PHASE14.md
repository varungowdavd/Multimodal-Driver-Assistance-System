# Phase 14 — Integrated validation and efficient rendering

This phase consolidates the existing stationary research prototype; it does not
change the fatigue classifier, capture cadence, evidence-fusion thresholds,
warning rules, geolocation simulation, or permissions.

## Changes
- Radar graphics render on demand when idle, coalesce updates into one scheduled
  frame, and stop while outside the viewport or the document is hidden. The
  latest state is rendered on return. Reduced-motion mode suppresses continuous
  sweep/orbit; updates and alerts still repaint the static scene.
- Digital twin respects document visibility as well as its existing viewport
  observer. Only graphics animation pauses; monitoring and warnings do not.
  Elapsed animation time is reset on resumption.
- Desktop startup reuses an existing service only when both its root identity and
  health endpoint match. Unknown/unhealthy port occupants are reported rather
  than stopped. Concurrent start requests share one startup promise. Closing
  retains the existing ownership-based shutdown behavior.
- A single cross-platform runner discovers the current automated test suites,
  runs them separately, reports duration/status, and exits nonzero for any
  failure, missing environment, or timeout.

## Windows: validate before launching
From the project root in PowerShell:

```powershell
node scripts/validate.mjs --check
node scripts/validate.mjs
```

Preflight checks test-file presence, the Node runner, key gateway dependencies,
and the service Python executable paths. It does NOT verify all installed
packages, downloaded checkpoints, microphone/camera permissions, or model health.
Default Python paths are each service's own `.venv/Scripts/python.exe` on
Windows (or `.venv/bin/python` on Linux). The runner does not install or download
anything. For a deliberate shared test environment, use
`--python /absolute/path/to/python`. To run only Node tests, use `--js-only`
(the summary explicitly excludes Python). A missing suite is NOT a pass.

Stop any running desktop instance before restarting with the latest source:
```powershell
cd desktop
npm.cmd start
```

The pre-existing browser smoke test is separate; it needs Playwright and a
compatible Chromium installation.

## Automated validation result
| Suite | Passed |
| --- | ---: |
| Gateway, dashboard, LAN, policy and simulation | 109 |
| Desktop launcher and analytics history | 12 |
| YOLO fatigue API and monitoring | 23 |
| Voice intelligence | 29 |
| Facial measurement API | 4 |
| **Total** | **177** |

Executed using Node 24 and an explicit shared Python 3.12 test interpreter on
the development host. Model interfaces use fixtures/mocks, and the networking
tests use loopback ephemeral ports and synthetic coordinates. No real inference
or real camera/microphone was performed. The radar scheduling regression test
verifies zero draws across 500 offscreen updates and a redraw with the latest
state on return; this is not a measured CPU utilization or FPS improvement.

## Target-laptop acceptance checklist (pending)
1. Start the desktop application and wait for its three local service health
   indicators. Confirm no duplicate owned Python processes are created.
2. With the laptop stationary, confirm camera and microphone consent. Exercise
   the awake/drowsy research monitor with approved stationary samples, and verify
   the existing warning behavior with sound explicitly enabled.
3. Switch between the dashboard sections; confirm radar and digital-twin state
   is current when shown again. Confirm on-screen evidence and analytics remain
   consistent. Test reduced-motion and session stop.
4. Use the existing synthetic proximity demo only. Verify nearby recipients,
   out-of-range exclusion, and session shutdown.
5. Close the desktop. Verify that the processes it owns terminate, while
   manually started services are not terminated. Reopen the application.

No claim is made about accuracy in traffic, roadworthiness, real-time latency on
the target laptop, or real vehicle control. Do not use this research prototype
while driving. Do not publish raw camera/microphone recordings or real locations.
