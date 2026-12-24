"""Research-only paired-camera evidence fusion. No alert or vehicle commands."""
from dataclasses import dataclass
from concurrent.futures import ThreadPoolExecutor
from math import isfinite
from time import monotonic
from urllib.request import (Request, build_opener, ProxyHandler, HTTPRedirectHandler)
import json
import uuid

MAX_AGE = 5.0   # seconds; stale paired evidence is unavailable
SAMPLE_INTERVAL = 1.0
YOLO_CONFIDENCE = .50
CLOSURE_DURATION = .8  # demonstration only
OPEN_EAR = .20         # same demonstration threshold as TemporalMetrics
MAX_RESPONSE = 1024 * 1024

@dataclass(frozen=True)
class Observation:
    captured: float
    face_box: tuple
    width: int
    height: int
    ear: float
    mar: float
    eye_closed_seconds: float
    mouth_open_seconds: float

@dataclass(frozen=True)
class Evidence:
    state: str
    reason: str
    label: str | None = None
    confidence: float | None = None
    age: float | None = None
    closure: float | None = None
    mouth: float | None = None

def unknown(reason):
    return Evidence("unknown",reason)

def parse_prediction(payload, observation):
    """Require a single accepted detection associated with the observed face."""
    if not isinstance(payload, dict) or payload.get("ok") is not True:
        return None
    shape=payload.get("image_shape")
    if not isinstance(shape,dict) or (shape.get("width"),shape.get("height"))!=(observation.width,observation.height):
        return None
    raw=payload.get("detections")
    if not isinstance(raw,list):
        return None
    accepted=[]
    left,top,right,bottom=observation.face_box
    for d in raw:
        try:
            label=d["class_name"]
            c=d["confidence"]
            if not isinstance(c,(float,int)) or isinstance(c,bool) or not isfinite(c) or not 0<=c<=1:
                return None
            if c<YOLO_CONFIDENCE:
                continue
            if label not in ("awake","drowsy"):
                return None
            x1,y1,x2,y2=(float(d["bbox"][key]) for key in ("x1","y1","x2","y2"))
            if not all(isfinite(x) for x in (x1,y1,x2,y2)) or not (0<=x1<x2<=observation.width and 0<=y1<y2<=observation.height):
                return None
            # The detection centre must fall inside the single landmark face region.
            if not (left <= (x1+x2)/2 <= right and top <= (y1+y2)/2 <= bottom):
                return None
            accepted.append((label,float(c)))
        except (KeyError,TypeError,ValueError,OverflowError):
            return None
    return accepted[0] if len(accepted)==1 else None

def fuse(observation, payload, now):
    """Compare synchronized streams; this is not a calibrated fatigue probability."""
    if observation is None:
        return unknown("No usable facial observation")
    age=now-observation.captured
    if not isfinite(age) or not 0<=age<=MAX_AGE:
        return unknown("Paired observation expired")
    if (not all(isfinite(x) and x>=0 for x in (observation.ear,observation.mar,observation.eye_closed_seconds,observation.mouth_open_seconds))
        or len(observation.face_box)!=4 or not all(isfinite(x) for x in observation.face_box)):
        return unknown("Invalid facial measurements")
    left,top,right,bottom=observation.face_box
    if not (0<=left<right<=observation.width and 0<=top<bottom<=observation.height):
        return unknown("Invalid face region")
    pred=parse_prediction(payload,observation)
    if pred is None:
        return unknown("YOLO evidence missing or ambiguous")
    label,confidence=pred
    closure=observation.eye_closed_seconds
    if label=="drowsy" and closure>=CLOSURE_DURATION:
        state,reason="aligned_closure","Drowsy prediction + sustained eye closure"
    elif label=="awake" and closure==0 and observation.ear>=OPEN_EAR:
        state,reason="aligned_open","Awake prediction + no measured eye closure"
    else:
        state,reason="mixed","YOLO and eye-closure evidence not aligned"
    return Evidence(state,reason,label,confidence,age,closure,observation.mouth_open_seconds)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("Local service redirect refused")

class YOLOClient:
    """Only the existing local API is allowed. No proxy, redirect or remote uploads."""
    def __init__(self, port=8001):
        if not isinstance(port,int) or not 1<=port<=65535:
            raise ValueError("Invalid loopback port")
        self.base=f"http://127.0.0.1:{port}"
        self.opener=build_opener(ProxyHandler({}),NoRedirect())

    def _json(self, route, body=None, headers=None):
        req=Request(self.base+route,data=body,headers=headers or {})
        with self.opener.open(req,timeout=4) as response:
            data=response.read(MAX_RESPONSE+1)
        if len(data)>MAX_RESPONSE:
            raise ValueError("Oversize response")
        return json.loads(data)

    def check(self):
        identity=self._json("/")
        health=self._json("/health")
        if identity.get("service")!="DriveSense fatigue detection" or health.get("status")!="healthy":
            raise ValueError("Expected healthy DriveSense YOLO service")
        classes=health.get("classes")
        if not isinstance(classes,dict) or set(classes.values())!={"awake","drowsy"}:
            raise ValueError("Expected previously confirmed awake/drowsy classes")
        return classes

    def predict(self,jpeg):
        boundary=uuid.uuid4().hex
        body=(f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"frame.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".encode()
              +jpeg+f"\r\n--{boundary}--\r\n".encode())
        return self._json("/predict",body,{"Content-Type":"multipart/form-data; boundary="+boundary})

class FusionWorker:
    """One in-flight frame at most. Capture time, not response time, defines age."""
    def __init__(self,client):
        self.client=client
        self.executor=ThreadPoolExecutor(max_workers=1)
        self.pending=None
        self.sent=None
        self.generation=0
        self.last_submit=-float("inf")
        self.result=unknown("Waiting for paired frame")
        self.result_capture=None
        self.aligned_count=0
        self.last_aligned=None

    def invalidate(self,reason="No usable face"):
        self.generation+=1
        self.result=unknown(reason)
        self.result_capture=None
        self.aligned_count=0
        self.last_aligned=None

    def ready(self,now):
        return self.pending is None and now-self.last_submit>=SAMPLE_INTERVAL

    def submit(self,observation,jpeg):
        if not self.ready(observation.captured):
            return False
        self.last_submit=observation.captured
        self.sent=(self.generation,observation)
        self.pending=self.executor.submit(self.client.predict,jpeg)
        return True

    def poll(self,now):
        if self.pending is not None and self.pending.done():
            generation,obs=self.sent
            fut=self.pending
            self.pending=None
            if generation==self.generation:
                try:
                    self.result=fuse(obs,fut.result(),now)
                except Exception:
                    self.result=unknown("YOLO API unavailable; check service")
                self.result_capture=obs.captured
                if self.result.state=="aligned_closure":
                    if self.last_aligned is None or obs.captured-self.last_aligned>MAX_AGE:
                        self.aligned_count=0
                    self.aligned_count+=1
                    self.last_aligned=obs.captured
                else:
                    self.aligned_count=0
                    self.last_aligned=None
        if self.result_capture is not None:
            if now-self.result_capture>MAX_AGE:
                self.invalidate("Paired observation expired")
            elif self.result.age is not None:
                r=self.result
                self.result=Evidence(r.state,r.reason,r.label,r.confidence,now-self.result_capture,r.closure,r.mouth)
        return self.result

    def close(self):
        self.executor.shutdown(wait=True,cancel_futures=True)
