'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const {
  DemoRegistry, validateLocation, haversineMeters, EARTH_RADIUS_M,
  LOCATION_TTL_MS, SESSION_TTL_MS, ALERT_COOLDOWN_MS,
  MIN_LOCATION_INTERVAL_MS, MAX_SESSIONS,
} = require('../demo-core');

const consent = { simulation: true, consent: true };
const offset = meters => meters / EARTH_RADIUS_M * 180 / Math.PI;
const location = meters => ({ latitude: offset(meters), longitude: 0 });
const event = () => ({ type: 'fatigue_demo', eventId: randomUUID() });
function fixture() {
  let now = 0;
  const registry = new DemoRegistry({ now: () => now, wallTime: () => '2026-01-01T00:00:00.000Z' });
  function driver(id, meters) {
    const registered = registry.register(id, consent);
    registry.updateLocation(id, location(meters));
    return registered;
  }
  return { registry, driver, advance: ms => { now += ms; } };
}

test('accepts zero and geographic extrema', () => {
  assert.deepEqual(validateLocation({ latitude: 0, longitude: 0 }), location(0));
  assert.deepEqual(validateLocation({ latitude: -90, longitude: 180 }), { latitude: -90, longitude: 180 });
});
test('rejects invalid or extra coordinate fields', () => {
  for (const payload of [
    { latitude: '0', longitude: 0 }, { latitude: NaN, longitude: 0 },
    { latitude: 0, longitude: Infinity }, { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: -181 }, { latitude: 0 }, { latitude: null, longitude: 0 },
  ]) assert.throws(() => validateLocation(payload), { code: 'invalid_location' });
  for (const payload of [null, [], { ...location(0), driverId: 'other' }]) {
    assert.throws(() => validateLocation(payload), { code: 'invalid_payload' });
  }
});
test('distance is symmetric and uses shortest path across antimeridian', () => {
  assert.equal(haversineMeters(location(0), location(0)), 0);
  assert.ok(Math.abs(haversineMeters(location(0), location(500)) - 500) < 1e-6);
  assert.equal(haversineMeters(location(0), location(100)), haversineMeters(location(100), location(0)));
  const d = haversineMeters({ latitude: 0, longitude: 179.999 }, { latitude: 0, longitude: -179.999 });
  assert.ok(d > 220 && d < 225);
});
test('unregistered participants cannot update or alert', () => {
  const { registry } = fixture();
  assert.throws(() => registry.updateLocation('a', location(0)), { code: 'not_registered' });
  assert.throws(() => registry.alert('a', event()), { code: 'not_registered' });
});
test('requires explicit simulation and consent', () => {
  const { registry } = fixture();
  for (const payload of [{ simulation: true }, { consent: true }, { simulation: true, consent: 'true' }]) {
    assert.throws(() => registry.register('a', payload), { code: 'consent_required' });
  }
  assert.throws(() => registry.register('a', { ...consent, driverId: 'other' }), { code: 'invalid_payload' });
});
test('routes only to fresh, nearby other sessions without exposing coordinates', () => {
  const { registry, driver } = fixture();
  const a = driver('a', 0);
  driver('b', 100); driver('c', 450); driver('d', 800);
  registry.register('e', consent);
  const { ack, deliveries } = registry.alert('a', event());
  assert.equal(ack.matchedSessions, 2);
  assert.deepEqual(deliveries.map(d => d.socketId), ['b', 'c']);
  assert.deepEqual(deliveries.map(d => d.event.distanceMeters), [100, 450]);
  for (const { event: e } of deliveries) {
    assert.equal(e.sourceId, a.driverId);
    assert.equal(e.alertId, ack.alertId);
    assert.equal(e.simulated, true);
    assert.equal(e.latitude, undefined);
    assert.equal(e.longitude, undefined);
    assert.equal(e.location, undefined);
  }
});
test('500 metre threshold separates 499 m and 501 m fixtures', () => {
  const { registry, driver } = fixture();
  driver('a', 0); driver('near', 499); driver('far', 501);
  assert.deepEqual(registry.alert('a', event()).deliveries.map(d => d.socketId), ['near']);
});
test('rejects duplicate event UUID even if letter case changes', () => {
  const { registry, driver, advance } = fixture();
  driver('a', 0);
  const e = event();
  registry.alert('a', e);
  advance(ALERT_COOLDOWN_MS);
  assert.throws(() => registry.alert('a', { ...e, eventId: e.eventId.toUpperCase() }), { code: 'duplicate_alert' });
});
test('rejects new events during cooldown and permits one afterward', () => {
  const { registry, driver, advance } = fixture();
  driver('a', 0);
  registry.alert('a', event());
  advance(ALERT_COOLDOWN_MS - 1);
  assert.throws(() => registry.alert('a', event()), { code: 'alert_cooldown' });
  advance(1);
  assert.equal(registry.alert('a', event()).ack.ok, true);
});
test('rejects malformed events and spoofed coordinates or driver IDs', () => {
  const { registry, driver } = fixture();
  driver('a', 0);
  assert.throws(() => registry.alert('a', { type: 'other', eventId: randomUUID() }), { code: 'invalid_alert' });
  assert.throws(() => registry.alert('a', { type: 'fatigue_demo', eventId: 'bad' }), { code: 'invalid_alert' });
  assert.throws(() => registry.alert('a', { ...event(), driverId: 'b' }), { code: 'invalid_payload' });
  assert.throws(() => registry.alert('a', { ...event(), latitude: 0 }), { code: 'invalid_payload' });
});
test('rate limits repeated location updates independently per session', () => {
  const { registry, driver, advance } = fixture();
  driver('a', 0); driver('b', 100);
  assert.throws(() => registry.updateLocation('a', location(10)), { code: 'rate_limited' });
  advance(MIN_LOCATION_INTERVAL_MS);
  assert.equal(registry.updateLocation('a', location(10)).ok, true);
  assert.equal(registry.updateLocation('b', location(110)).ok, true);
});
test('rejects stale source and excludes stale targets', () => {
  const { registry, driver, advance } = fixture();
  driver('a', 0); driver('b', 100); driver('c', 200);
  advance(LOCATION_TTL_MS + 1);
  assert.throws(() => registry.alert('a', event()), { code: 'stale_location' });
  registry.updateLocation('a', location(0));
  registry.updateLocation('c', location(200));
  assert.deepEqual(registry.alert('a', event()).deliveries.map(d => d.socketId), ['c']);
});
test('registration is idempotent and independent for distinct sockets', () => {
  const { registry, driver } = fixture();
  const a = driver('a', 0);
  assert.equal(registry.register('a', consent).driverId, a.driverId);
  assert.notEqual(registry.register('b', consent).driverId, a.driverId);
  assert.equal(registry.health().sessions, 2);
  assert.equal(registry.health().freshLocations, 1);
});
test('removes disconnected and expired sessions', () => {
  const { registry, driver, advance } = fixture();
  driver('a', 0); driver('b', 100);
  registry.remove('b');
  assert.equal(registry.health().sessions, 1);
  assert.equal(registry.alert('a', event()).ack.matchedSessions, 0);
  advance(SESSION_TTL_MS + 1);
  assert.equal(registry.health().sessions, 0);
  assert.throws(() => registry.alert('a', event()), { code: 'not_registered' });
});
test('enforces bounded session capacity', () => {
  const { registry } = fixture();
  for (let i = 0; i < MAX_SESSIONS; i++) registry.register(String(i), consent);
  assert.throws(() => registry.register('overflow', consent), { code: 'capacity' });
  registry.remove('0');
  assert.equal(registry.register('new', consent).ok, true);
});
