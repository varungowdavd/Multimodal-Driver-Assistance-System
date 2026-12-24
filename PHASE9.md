# Phase 9 — Interactive vehicle digital twin

The local DriveSense desktop cockpit now includes a procedural 3D vehicle
simulation. It uses projected three-dimensional geometry and Canvas 2D,
without adding npm or Python dependencies. It is a stylized research model,
not a real car interface or a calibrated simulator.

## Run on the Windows laptop

1. Close any running DriveSense desktop windows and old dashboard terminals.
2. In PowerShell at the project root:

   ```powershell
   git switch drivesense-development
   git pull --ff-only origin drivesense-development
   cd geolocation-server
   npm.cmd run test:twin
   cd ..\desktop
   npm.cmd start
   ```

   Use the existing installed environments and desktop dependencies.
   If the checkout already has uncommitted changes, inspect `git status`
   and preserve them before switching or pulling. Do not reset or force-pull.

3. Open **Vehicle**. Drag the model, rotate it with the buttons, choose
   **Orbit** or **Cabin cutaway**. Use **Reset view** to restore the camera.
4. Try the manual climate, media, volume, headlights and door controls.
   **Reset states** restores the simulation's initial values.
5. With the voice server healthy, press one of the commands in the vehicle
   panel, or record a command in **Voice commands**. Both use the existing
   classifier. A recognized, supported, non-executed result changes the twin.

| Classifier intent | Simulated change |
| --- | --- |
| air_conditioning_on / air_conditioning_off | Climate on / off; cabin cutaway shows airflow |
| play_music / pause_music | Silent media state and visual display |
| volume_up / volume_down | Media level ±10 percentage points, clamped 0–100 |

Headlights and doors are manual controls only. Unsupported or rejected
classification results leave the simulation state unchanged. The scene
automatically opens the cabin cutaway for accepted AC/media commands.
The media level is independent of the existing audible fatigue warning.
No music or actual vehicle control is performed. The model state is
in-memory and resets when the window reloads.

## Validation

`npm.cmd run test:twin` tests the allowlist, rejected classifier outputs,
state transitions, volume limits, manual actions, finite perspective
geometry, renderer calls, mounted control wiring and static gateway.
`npm.cmd run test:dashboard` runs the full previous dashboard suite plus
the new tests. Automated tests use simulated inputs and renderer calls.
The final Electron layout, microphone, and real local model integration
must be checked on the target Windows laptop. Reduced-motion users have
orbit disabled and immediate door movement. Animation pauses when
the canvas is outside the viewport and is limited to approximately 30 fps.

## Safety and scope

Demonstrate while stationary. No CAN bus, physical controls, live GPS,
music transmission or new network exposure. The LAN phone test is a
separate deferred task; its existing scripts are retained.
