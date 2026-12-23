'use strict';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const EARTH_RADIUS_M = 6371000;
const RADIUS_M = 500;
const LOCATION_TTL_MS = 30000;
const SESSION_TTL_MS = 120000;
const ALERT_COOLDOWN_MS = 20000;
const EVENT_TTL_MS = 300000;
const MIN_LOCATION_INTERVAL_MS = 250;
const MAX_SESSIONS = 128;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Geodesic approximation used only for synthetic demo coordinates.
function haversineMeters(a, b) {
  const radians = n => n * Math.PI / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2)**2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2)**2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

class DemoError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function payloadOnly(payload, keys) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).some(key => !keys.includes(key))) {
    throw new DemoError('invalid_payload', 'Unexpected or invalid fields');
  }
}

function validateLocation(payload) {
  payloadOnly(payload, ['latitude', 'longitude']);
  const { latitude, longitude } = payload;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new DemoError('invalid_location', 'Latitude and longitude must be finite numbers in range');
  }
  return { latitude, longitude };
}

class DemoRegistry {
  constructor({ now = () => performance.now(), wallTime = () => new Date().toISOString() } = {}) {
    this.now = now;
    this.wallTime = wallTime;
    this.sessions = new Map();
  }

  prune() {
    const now = this.now();
    for (const [socketId, session] of this.sessions) {
      if (now - session.lastActivity > SESSION_TTL_MS) {
        this.sessions.delete(socketId);
        continue;
      }
      if (session.location && now - session.location.updatedAt > LOCATION_TTL_MS) {
        session.location = null;
      }
      for (const [id, time] of session.seenEvents) {
        if (now - time > EVENT_TTL_MS) session.seenEvents.delete(id);
      }
    }
  }

  register(socketId, payload) {
    payloadOnly(payload, ['simulation', 'consent']);
    if (payload.simulation !== true || payload.consent !== true) {
      throw new DemoError('consent_required', 'Synthetic-location simulation requires explicit consent');
    }
    this.prune();
    let session = this.sessions.get(socketId);
    if (!session) {
      if (this.sessions.size >= MAX_SESSIONS) {
        throw new DemoError('capacity', 'Demo session limit reached');
      }
      session = {
        driverId: randomUUID(), lastActivity: this.now(),
        location: null, lastLocationAt: null, lastAlertAt: null, seenEvents: new Map(),
      };
      this.sessions.set(socketId, session);
    }
    session.lastActivity = this.now();
    return { ok: true, driverId: session.driverId, simulated: true, radiusMeters: RADIUS_M };
  }

  requireSession(socketId) {
    this.prune();
    const session = this.sessions.get(socketId);
    if (!session) throw new DemoError('not_registered', 'Register a demo session first');
    return session;
  }

  updateLocation(socketId, payload) {
    const session = this.requireSession(socketId);
    const coords = validateLocation(payload);
    const now = this.now();
    if (session.lastLocationAt !== null && now - session.lastLocationAt < MIN_LOCATION_INTERVAL_MS) {
      throw new DemoError('rate_limited', 'Location updates are too frequent');
    }
    session.location = { ...coords, updatedAt: now };
    session.lastLocationAt = now;
    session.lastActivity = now;
    return { ok: true, simulated: true, locationTtlSeconds: LOCATION_TTL_MS / 1000 };
  }

  alert(socketId, payload) {
    const session = this.requireSession(socketId);
    payloadOnly(payload, ['eventId', 'type']);
    if (payload.type !== 'fatigue_demo' || typeof payload.eventId !== 'string' || !UUID.test(payload.eventId)) {
      throw new DemoError('invalid_alert', 'A fatigue_demo event and UUID are required');
    }
    if (!session.location) throw new DemoError('stale_location', 'Provide a fresh synthetic location first');
    const now = this.now();
    const eventId = payload.eventId.toLowerCase();
    if (session.seenEvents.has(eventId)) {
      throw new DemoError('duplicate_alert', 'Event already processed');
    }
    if (session.lastAlertAt !== null && now - session.lastAlertAt < ALERT_COOLDOWN_MS) {
      throw new DemoError('alert_cooldown', 'Demo alert cooldown is active');
    }

    session.lastActivity = now;
    session.lastAlertAt = now;
    session.seenEvents.set(eventId, now);
    const timestamp = this.wallTime();
    const alertId = randomUUID();
    const deliveries = [];
    for (const [target, other] of this.sessions) {
      if (target === socketId || !other.location) continue;
      const distance = haversineMeters(session.location, other.location);
      if (distance <= RADIUS_M) {
        deliveries.push({
          socketId: target,
          event: {
            alertId, sourceId: session.driverId, type: 'fatigue_demo',
            simulated: true, distanceMeters: Math.round(distance), timestamp,
            message: 'Synthetic nearby-driver fatigue event (research demo only)',
          },
        });
      }
    }
    return {
      ack: { ok: true, alertId, simulated: true, matchedSessions: deliveries.length },
      deliveries,
    };
  }

  remove(socketId) {
    this.sessions.delete(socketId);
    return { ok: true, simulated: true };
  }

  health() {
    this.prune();
    return {
      status: 'healthy', mode: 'simulation', storage: 'memory', radiusMeters: RADIUS_M,
      sessions: this.sessions.size,
      freshLocations: Array.from(this.sessions.values()).filter(s => s.location !== null).length,
      locationTtlSeconds: LOCATION_TTL_MS / 1000,
    };
  }
}

module.exports = { DemoRegistry, DemoError, validateLocation, haversineMeters,
  EARTH_RADIUS_M, RADIUS_M, LOCATION_TTL_MS, SESSION_TTL_MS, ALERT_COOLDOWN_MS,
  MIN_LOCATION_INTERVAL_MS, MAX_SESSIONS };
