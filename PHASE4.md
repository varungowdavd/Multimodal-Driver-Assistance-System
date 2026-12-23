# Phase 4 — Local proximity and notification simulation

The new demo is independent of the inherited Redis-based service. It uses
Node.js and Socket.IO with in-memory sessions and synthetic coordinates.
No browser GPS, live location collection, Redis, Docker, or vehicle connection
is required. Run only on your own computer with simulated data.

## Windows setup (Node.js 20 or newer)

From a PowerShell terminal in the project root, on the
`drivesense-development` branch:

```powershell
git branch --show-current
git pull --ff-only origin drivesense-development
cd geolocation-server
npm.cmd ci
npm.cmd test
npm.cmd run demo
```

The test suite contains 15 unit tests. Keep the server running on
http://127.0.0.1:3001. In a **separate PowerShell terminal**:

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance\geolocation-server"
Invoke-RestMethod http://127.0.0.1:3001/health | ConvertTo-Json
npm.cmd run demo:test
```

If your project is in another folder, use that path instead. Run the test
against a dedicated demo instance without other clients connected. The test
creates four independent Socket.IO connections at synthetic coordinates,
sends one synthetic fatigue event and checks actual received notifications.

| Session | Distance from A | Expected result |
|---|---:|---|
| A | 0 m | Sender; no notification |
| B | 100 m | Receives notification |
| C | 450 m | Receives notification |
| D | 800 m | No notification |

Expected final messages:

```text
PASS: 2 of 3 other synthetic sessions notified; source and 800 m session excluded.
PASS: duplicate and cooldown protections.
```

Stop the server with Ctrl+C. All demo sessions are held in memory and disappear
on disconnect or restart. If port 3001 is occupied, stop the old demo or use
another port with `$env:DRIVESENSE_DEMO_PORT = "3002"` in the server terminal
and `$env:DRIVESENSE_DEMO_URL = "http://127.0.0.1:3002"` in the client terminal.

## Local API contract

Socket.IO requests require acknowledgment callbacks.

| Event | Payload | Successful result |
|---|---|---|
| register | `{"simulation":true,"consent":true}` | Server-generated session driver ID |
| update_location | `{"latitude":0,"longitude":0}` | Updates sender's synthetic location |
| drowsy_alert | `{"eventId":"<UUID>","type":"fatigue_demo"}` | Alert ID and matchedSessions count |
| unregister | `{}` | Removes sender's session |
| nearby_alert | Server event, not a client request | Simulated event ID, ephemeral source ID, rounded distance and timestamp |

Errors return `{"ok":false,"code":"...","error":"..."}`. The health endpoint
returns demo mode and aggregate session counts, not locations.

The session is bound to its Socket.IO connection (not a caller-provided driver
ID). Coordinates must be finite geographic numbers. Haversine distance
approximates straight-line surface distance. Only other sessions with fresh
locations within 500 m are matched. Location updates are limited to one per
250 ms; locations expire after 30 seconds; inactive sessions expire after
120 seconds. A sender may create one alert per 20 seconds, and repeated event
UUIDs are rejected for five minutes while that session remains active. Clients
must renew synthetic locations when needed. Notification payloads do not
contain exact source coordinates; the distance and ephemeral ID are still
information about the simulated source.

## Validation and limitations

The unit suite passed all 15 tests, and the four-client live Socket.IO demo
passed in development using Node.js 24. Actual laptop validation is the next
step. The demo uses a loopback-only listener and permits local development
origins; it does not authenticate a real driver or verify location accuracy.
The consent flag is a simulation opt-in, not a complete privacy or identity
system. A matched session is not proof of successful receipt or human
attention. The test verifies receipt only for its own controlled connections.

This is an academic, stationary simulation, not a real-world collision
warning system. Synthetic events and notifications are not validated vehicle
safety signals. No real GPS or automatic vehicle control is implemented, and
the camera, voice and geolocation services are not yet connected to a common
application. The original Redis service (`npm start`) is unchanged and has
not been validated in Phase 4.
