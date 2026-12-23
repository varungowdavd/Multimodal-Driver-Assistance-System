'use strict';

const { io } = require('socket.io-client');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { EARTH_RADIUS_M } = require('./demo-core');

const address = process.env.DRIVESENSE_DEMO_URL || 'http://127.0.0.1:3001';
const offset = meters => meters / EARTH_RADIUS_M * 180 / Math.PI;
const fixtures = [
  { label: 'Driver A (source)', lat: 0, lng: 0 },
  { label: 'Driver B (~100 m)', lat: offset(100), lng: 0 },
  { label: 'Driver C (~450 m)', lat: offset(450), lng: 0 },
  { label: 'Driver D (~800 m)', lat: offset(800), lng: 0 },
];

function send(socket, event, data) {
  return new Promise((resolve, reject) => socket.timeout(5000).emit(event, data, (error, ack) => {
    if (error) reject(error);
    else resolve(ack);
  }));
}

function connected(socket) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Connection timed out')), 5000);
    socket.once('connect', () => { clearTimeout(timeout); resolve(); });
    socket.once('connect_error', e => { clearTimeout(timeout); reject(e); });
    socket.connect();
  });
}

async function main() {
  const drivers = fixtures.map(fixture => ({
    ...fixture, socket: io(address, { autoConnect: false, reconnection: false }), alerts: [],
  }));
  try {
    for (const d of drivers) {
      d.socket.on('nearby_alert', event => {
        d.alerts.push(event);
        console.log(d.label + ' received simulated alert at ' + event.distanceMeters + ' m');
      });
      await connected(d.socket);
      const registered = await send(d.socket, 'register', { simulation: true, consent: true });
      assert.equal(registered.ok, true, JSON.stringify(registered));
      const location = await send(d.socket, 'update_location', { latitude: d.lat, longitude: d.lng });
      assert.equal(location.ok, true, JSON.stringify(location));
      console.log(d.label + ' registered with synthetic location');
    }

    const health = await fetch(address + '/health').then(r => r.json());
    assert.equal(health.mode, 'simulation');
    assert.equal(health.radiusMeters, 500);
    const eventId = randomUUID();
    const alert = await send(drivers[0].socket, 'drowsy_alert', { eventId, type: 'fatigue_demo' });
    assert.equal(alert.ok, true, JSON.stringify(alert));
    assert.equal(alert.matchedSessions, 2, JSON.stringify(alert));
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.deepEqual(drivers.map(d => d.alerts.length), [0, 1, 1, 0]);
    assert.equal(drivers[1].alerts[0].simulated, true);
    assert.equal(drivers[1].alerts[0].location, undefined);
    const duplicate = await send(drivers[0].socket, 'drowsy_alert', { eventId, type: 'fatigue_demo' });
    assert.equal(duplicate.code, 'duplicate_alert');
    const cooldown = await send(drivers[0].socket, 'drowsy_alert', { eventId: randomUUID(), type: 'fatigue_demo' });
    assert.equal(cooldown.code, 'alert_cooldown');
    console.log('PASS: 2 of 3 other synthetic sessions notified; source and 800 m session excluded.');
    console.log('PASS: duplicate and cooldown protections.');
  } finally {
    for (const driver of drivers) driver.socket.disconnect();
  }
}

main().catch(error => { console.error('Demo test failed:', error.message); process.exitCode = 1; });
