"""Experimental face geometry and timestamp-based events; no safety classifier."""
from dataclasses import dataclass
from math import isfinite, dist, atan2, hypot, degrees
from collections import deque
import numpy as np

EYE_A = (33, 160, 158, 133, 153, 144)
EYE_B = (362, 385, 387, 263, 373, 380)
MOUTH = (61, 13, 291, 14)
REQUIRED = set(EYE_A + EYE_B + MOUTH)

@dataclass(frozen=True)
class Features:
    ear: float
    mar: float

def eye_ratio(points, indices):
    a, b, c, d, e, f = (points[i] for i in indices)
    width = dist(a, d)
    if width < 8:
        raise ValueError("Eye width too small")
    return (dist(b, f) + dist(c, e)) / (2 * width)

def face_features(landmarks, width, height):
    """Scale normalized coordinates before computing 2-D distances."""
    if len(landmarks) <= max(REQUIRED) or min(width, height) <= 0:
        return None
    points = {}
    for i in REQUIRED:
        p = landmarks[i]
        if not all(isfinite(v) and 0 <= v <= 1 for v in (p.x, p.y)):
            return None
        points[i] = (p.x * width, p.y * height)
    try:
        ear = (eye_ratio(points, EYE_A) + eye_ratio(points, EYE_B)) / 2
        a, b, c, d = (points[i] for i in MOUTH)
        mouth_width = dist(a, c)
        if mouth_width < 8:
            return None
        return Features(ear, dist(b, d) / mouth_width)
    except ValueError:
        return None

def pose_angles(matrix):
    """Approximate canonical-face orientation, XYZ Euler angles in degrees.
    Not calibrated gaze, distraction, or road-relative head pose."""
    a = np.asarray(matrix, dtype=float)
    if a.shape != (4, 4) or not np.isfinite(a).all():
        return None
    try:
        u, values, vt = np.linalg.svd(a[:3,:3])
        if values[-1] < 1e-6:
            return None
        rotation = u @ vt
        if np.linalg.det(rotation) < 0:
            return None
        sy = hypot(rotation[0,0], rotation[1,0])
        if sy < 1e-6:
            return None
        return tuple(degrees(v) for v in (
            atan2(rotation[2,1], rotation[2,2]),
            atan2(-rotation[2,0], sy),
            atan2(rotation[1,0], rotation[0,0])))
    except np.linalg.LinAlgError:
        return None

class TemporalMetrics:
    """Demonstration thresholds, not clinically or road validated.
    Missing observations interrupt a candidate; never bridge long gaps."""
    def __init__(self, eye_threshold=.20, mouth_threshold=.45, max_gap=.5):
        if not all(isfinite(v) and v > 0 for v in
                   (eye_threshold,mouth_threshold,max_gap)):
            raise ValueError("Thresholds must be positive")
        self.eye_threshold = eye_threshold
        self.mouth_threshold = mouth_threshold
        self.max_gap = max_gap
        self.last = None
        self.eye_since = self.mouth_since = None
        self.blinks = deque(maxlen=600)
        self.mouth_events = deque(maxlen=600)

    def observe(self, timestamp, features):
        if not isfinite(timestamp) or (self.last is not None and timestamp <= self.last):
            raise ValueError("Timestamps must be finite and strictly increasing")
        while self.blinks and timestamp-self.blinks[0] > 60:
            self.blinks.popleft()
        while self.mouth_events and timestamp-self.mouth_events[0] > 60:
            self.mouth_events.popleft()
        if self.last is None or timestamp-self.last > self.max_gap:
            self.eye_since = self.mouth_since = None
        self.last = timestamp
        if features is None or not all(isfinite(v) and v >= 0 for v in
                                       (features.ear,features.mar)):
            self.eye_since = self.mouth_since = None
            return {"state":"unknown", "eye_closed_seconds":None,
                    "mouth_open_seconds":None, "blinks_60s":len(self.blinks),
                    "mouth_events_60s":len(self.mouth_events)}
        if features.ear < self.eye_threshold:
            if self.eye_since is None:
                self.eye_since = timestamp
        elif self.eye_since is not None:
            duration = timestamp-self.eye_since
            if .08 <= duration <= .5:
                self.blinks.append(timestamp)
            self.eye_since = None
        if features.mar > self.mouth_threshold:
            if self.mouth_since is None:
                self.mouth_since = timestamp
        elif self.mouth_since is not None:
            if timestamp-self.mouth_since >= 1:
                self.mouth_events.append(timestamp)
            self.mouth_since = None
        return {"state":"observed", "eye_closed_seconds":0 if self.eye_since is None else timestamp-self.eye_since,
                "mouth_open_seconds":0 if self.mouth_since is None else timestamp-self.mouth_since,
                "blinks_60s":len(self.blinks), "mouth_events_60s":len(self.mouth_events)}
