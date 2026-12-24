# Two-laptop Wi-Fi proximity test

This is a separate temporary synthetic LAN room (port 3002). It tests
delivery between two physical devices using fixed simulated locations
and the existing 500 m Haversine routing. It does not expose the
desktop gateway, YOLO, voice, landmark API, or any real GPS coordinates.
The main application remains loopback-only and unchanged.

## Host laptop

Both laptops must be on the same trusted private Wi-Fi. From PowerShell:

```powershell
cd "C:\Users\varun\OneDrive\Desktop\Multi Model Driver Assistance"
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd geolocation-server
npm.cmd run test:lan
npm.cmd run lan
```

No new npm packages are required if the geolocation node_modules from
previous phases are present. If missing, run npm.cmd ci in this folder.

The server prints the actual chosen private Wi-Fi address and a freshly
generated temporary room code. Keep the terminal running. If Windows
asks about firewall access, permit the Node server only on trusted
private networks. Do not disable the firewall, allow public-network
access, or configure router port forwarding.

If there are multiple adapters and automatic selection fails:

```powershell
npm.cmd run lan -- --list
```

Find the Wi-Fi interface's address in the displayed list, then use
`npm.cmd run lan -- --host <your-Wi-Fi-IPv4-address>`, replacing the
placeholder. The server rejects all-interface and public addresses and
addresses not assigned to the local laptop.

## Join from two laptops

1. On the host and the friend's laptop, open the exact URL printed by the
   host terminal (example: http://192.168.1.20:3002/; do not copy this
   example if the host printed a different address).
2. Share the temporary code privately. Both users enter it and check
   consent. No account, app download or model install is needed on the
   friend's laptop.
3. Choose A (0 m) on the host and B (100 m) on the friend. Select Join
   room on both and wait for Room connected and the confirmed position.
4. On A select Send simulated alert. B should display Nearby test alert
   received, distance 100 m. A should show matched 1 and confirmed 1.
   Matched means the server selected that socket; confirmed means
   the receiving browser acknowledged the event, not that a person
   necessarily saw it.
5. On B select D (800 m). Wait until the new position is refreshed,
   and on A wait for the 20-second cooldown to finish before sending
   the next test event. A should show matched 0, confirmed 0; B's
   received count must not increase.
6. Repeat using C (450 m). Then disconnect the clients and press Ctrl+C
   in the host terminal to stop the room and discard its temporary code.

## Privacy and restrictions

The room binds one specific private IPv4 address, uses a random
temporary join code and exact same-origin checks, limits socket
capacity and authentication attempts, and requires consent before
registration. Only predefined synthetic location slots are accepted.
Connections, locations and receipts are held in memory and expire.
No model APIs are proxied, no personal accounts are requested,
and no images/audio/location histories are stored.

The room uses HTTP on trusted Wi-Fi; transport is **not encrypted**,
so a join code is not a replacement for TLS or production authentication.
Never reuse a real password as a code, enable public/internet access,
or test actual safety alerts while driving. Users must stay stationary.
The test button generates a simulation event; the main cockpit is not
connected to this LAN room's alert pipeline yet.

If the friend's laptop cannot reach the page, verify both are on
the same private network, the host address is current, and the host
terminal is running. Guest Wi-Fi may isolate devices. Ask for help
rather than disabling the firewall.

## Validation

Eight automated checks passed (six server/socket tests with actual
independent Socket.IO clients on loopback and two simulated UI
integration tests). They verify join code rejection, consent, preset
validation, a 100 m matched/confirmed delivery, 800 m exclusion,
cooldown, duplicate receipts, and blocked private API routes/origins.
Actual Wi-Fi/firewall behavior and real browser layout on the two
Windows laptops remain to be tested.
