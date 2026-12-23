"""Ephemeral, single-subject temporal monitoring for stationary demo sessions."""
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from threading import Lock
from time import monotonic
from uuid import uuid4, UUID

from fastapi import File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

THRESHOLD = 3
MAX_GAP = 10.0
MIN_INTERVAL = 0.5
COOLDOWN = 20.0
SESSION_TTL = 600.0
MAX_SESSIONS = 32


class SessionRequest(BaseModel):
    drowsy_class_ids: list[int] = Field(min_length=1)
    awake_class_ids: list[int] = Field(default_factory=list)
    min_confidence: float = Field(default=0.6, ge=0.0, le=1.0)


@dataclass
class MonitorSession:
    drowsy_ids: set[int]
    awake_ids: set[int]
    confidence: float
    last_activity: float
    lock: Lock = field(default_factory=Lock, repr=False)
    last_sequence: int = 0
    last_time: float | None = None
    state: str = "unknown"
    streak: int = 0
    latched: bool = False
    last_event_time: float | None = None
    total_events: int = 0

    def classify(self, detections):
        # Mixed evidence, missing detections, irrelevant labels and low confidence
        # are unknown. An absent drowsy detection does not prove alertness.
        ids = {d["class_id"] for d in detections if d["confidence"] >= self.confidence}
        drowsy = bool(ids & self.drowsy_ids)
        awake = bool(ids & self.awake_ids)
        if drowsy and not awake:
            return "drowsy"
        if awake and not drowsy:
            return "awake"
        return "unknown"

    def check_sequence(self, sequence, now):
        if sequence <= self.last_sequence:
            raise HTTPException(409, "Duplicate or out-of-order frame")
        if self.last_time is not None and now - self.last_time < MIN_INTERVAL:
            raise HTTPException(429, "Frames must be at least 0.5 seconds apart")

    def observe(self, sequence, now, detections):
        self.check_sequence(sequence, now)
        if (sequence != self.last_sequence + 1
                or self.last_time is not None and now - self.last_time > MAX_GAP):
            self.streak = 0
        self.state = self.classify(detections)
        event = None
        if self.state == "drowsy":
            self.streak = min(self.streak + 1, THRESHOLD)
            cooled = self.last_event_time is None or now - self.last_event_time >= COOLDOWN
            if self.streak == THRESHOLD and not self.latched and cooled:
                self.latched = True
                self.last_event_time = now
                self.total_events += 1
                event = {
                    "event_id": str(uuid4()),
                    "type": "fatigue_demo",
                    "sequence": sequence,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
        else:
            self.streak = 0
            if self.state == "awake":
                self.latched = False
            # Unknown clears the streak but cannot rearm an existing event.
        self.last_sequence = sequence
        self.last_time = now
        return event

    def clear_streak_after_failure(self):
        self.streak = 0
        self.state = "unknown"

    def snapshot(self):
        age = None if self.last_time is None else max(0.0, monotonic() - self.last_time)
        stale = age is None or age > MAX_GAP
        return {
            "state": "unknown" if stale else self.state,
            "consecutive_drowsy": 0 if stale else self.streak,
            "observation_age_seconds": age,
            "observation_stale": stale,
            "required_observations": THRESHOLD,
            "last_sequence": self.last_sequence,
            "alert_latched": self.latched,
            "events_generated": self.total_events,
            "experimental_min_confidence": self.confidence,
        }


class SessionRegistry:
    def __init__(self):
        self.sessions = {}
        self.lock = Lock()

    def _prune(self, now):
        expired = [key for key, s in self.sessions.items()
                   if not s.lock.locked() and now - s.last_activity > SESSION_TTL]
        for key in expired:
            del self.sessions[key]

    def create(self, request, labels):
        drowsy = set(request.drowsy_class_ids)
        awake = set(request.awake_class_ids)
        if drowsy & awake:
            raise HTTPException(422, "Drowsy and awake class IDs must not overlap")
        if not (drowsy | awake).issubset(labels):
            raise HTTPException(422, "Class IDs must be chosen from /health")
        now = monotonic()
        with self.lock:
            self._prune(now)
            if len(self.sessions) >= MAX_SESSIONS:
                raise HTTPException(429, "Too many active monitor sessions")
            key = uuid4()
            session = MonitorSession(drowsy, awake, request.min_confidence, now)
            self.sessions[key] = session
            return key, session

    @contextmanager
    def use(self, key):
        with self.lock:
            self._prune(monotonic())
            session = self.sessions.get(key)
            if session is None:
                raise HTTPException(404, "Monitor session not found or expired")
            if not session.lock.acquire(blocking=False):
                raise HTTPException(409, "Monitor session is busy; wait for the previous frame")
        try:
            yield session
        finally:
            with self.lock:
                session.last_activity = monotonic()
                session.lock.release()

    def delete(self, key):
        with self.lock:
            self._prune(monotonic())
            session = self.sessions.get(key)
            if session is None:
                raise HTTPException(404, "Monitor session not found or expired")
            if session.lock.locked():
                raise HTTPException(409, "Wait until the current frame completes")
            del self.sessions[key]


def install_monitor_routes(app, predict):
    @app.post("/monitor/sessions", status_code=201, tags=["Temporal monitoring"])
    def create_session(request: SessionRequest):
        if app.state.model is None:
            raise HTTPException(503, "Model not loaded; inspect server logs")
        key, session = app.state.monitors.create(request, app.state.labels)
        return {
            "session_id": str(key), **session.snapshot(),
            "drowsy_class_ids": sorted(session.drowsy_ids),
            "awake_class_ids": sorted(session.awake_ids),
            "min_interval_seconds": MIN_INTERVAL,
            "max_gap_seconds": MAX_GAP,
            "cooldown_seconds": COOLDOWN,
        }

    @app.get("/monitor/sessions/{session_id}", tags=["Temporal monitoring"])
    def get_session(session_id: UUID):
        with app.state.monitors.use(session_id) as session:
            return {"session_id": str(session_id), **session.snapshot()}

    @app.post("/monitor/sessions/{session_id}/frame", tags=["Temporal monitoring"])
    def monitor_frame(session_id: UUID, sequence: int = Query(ge=1), file: UploadFile = File(...)):
        try:
            with app.state.monitors.use(session_id) as session:
                now = monotonic()
                session.check_sequence(sequence, now)
                try:
                    result = predict(file)
                except HTTPException:
                    session.clear_streak_after_failure()
                    raise
                observations = result["detections"] if monotonic() - now <= MAX_GAP else []
                event = session.observe(sequence, now, observations)
                return {"session_id": str(session_id), **session.snapshot(), "event": event, **result}
        finally:
            file.file.close()

    @app.delete("/monitor/sessions/{session_id}", tags=["Temporal monitoring"])
    def delete_session(session_id: UUID):
        app.state.monitors.delete(session_id)
        return {"deleted": True}
