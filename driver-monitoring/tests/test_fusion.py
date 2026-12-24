import unittest
from dataclasses import replace
from concurrent.futures import Future
from fusion import Observation,fuse,YOLOClient,FusionWorker,MAX_AGE

OBS=Observation(10,(100,100,300,300),640,480,.12,.5,1.2,1.5)
def payload(label="drowsy",confidence=.85):
    return {"ok":True,"image_shape":{"width":640,"height":480},
            "detections":[{"class_name":label,"confidence":confidence,
               "bbox":{"x1":110,"y1":110,"x2":290,"y2":290}}]}

class TestFusion(unittest.TestCase):
    def test_alignment(self):
        v=fuse(OBS,payload(),11)
        self.assertEqual(v.state,"aligned_closure")
        self.assertEqual(v.closure,1.2)
        self.assertEqual(v.confidence,.85)
    def test_open_eyes_not_safety_guarantee(self):
        self.assertEqual(fuse(replace(OBS,ear=.30,eye_closed_seconds=0),payload("awake"),11).state,"aligned_open")
    def test_just_started_eye_closure_is_not_open(self):
        self.assertEqual(fuse(replace(OBS,eye_closed_seconds=0),payload("awake"),11).state,"mixed")
    def test_invalid_face_region(self):
        self.assertEqual(fuse(replace(OBS,face_box=(100,100,100,200)),payload(),11).state,"unknown")
    def test_disagreement(self):
        self.assertEqual(fuse(OBS,payload("awake"),11).state,"mixed")
        self.assertEqual(fuse(replace(OBS,eye_closed_seconds=0),payload(),11).state,"mixed")
    def test_missing_and_stale(self):
        self.assertEqual(fuse(None,payload(),11).state,"unknown")
        self.assertEqual(fuse(OBS,payload(),10+MAX_AGE+.01).state,"unknown")
        self.assertEqual(fuse(OBS,payload(),9).state,"unknown")
    def test_low_confidence(self):
        self.assertEqual(fuse(OBS,payload(confidence=.2),11).state,"unknown")
    def test_conflicting_detections(self):
        p=payload()
        p["detections"]+=payload("awake")["detections"]
        self.assertEqual(fuse(OBS,p,11).state,"unknown")
    def test_wrong_face(self):
        p=payload()
        p["detections"][0]["bbox"]={"x1":400,"y1":10,"x2":500,"y2":90}
        self.assertEqual(fuse(OBS,p,11).state,"unknown")
    def test_wrong_shape_or_label(self):
        p=payload()
        p["image_shape"]["height"]=200
        self.assertEqual(fuse(OBS,p,11).state,"unknown")
        self.assertEqual(fuse(OBS,payload("other"),11).state,"unknown")
    def test_invalid_numeric(self):
        self.assertEqual(fuse(OBS,payload(confidence=float("nan")),11).state,"unknown")
        self.assertEqual(fuse(replace(OBS,ear=float("nan")),payload(),11).state,"unknown")
    def test_expired_and_discarded_response(self):
        w=FusionWorker(None)
        try:
            f=Future()
            w.pending=f;w.sent=(w.generation,OBS)
            w.invalidate()
            f.set_result(payload())
            self.assertEqual(w.poll(11).state,"unknown")
            f2=Future();f2.set_result(payload())
            w.pending=f2;w.sent=(w.generation,OBS)
            self.assertEqual(w.poll(11).state,"aligned_closure")
            self.assertEqual(w.aligned_count,1)
            self.assertEqual(w.poll(16).state,"unknown")
            self.assertEqual(w.aligned_count,0)
        finally:
            w.close()
    def test_single_request_backpressure(self):
        class Client:
            def predict(self,jpeg):return payload()
        w=FusionWorker(Client())
        try:
            self.assertTrue(w.submit(OBS,b"fake"))
            self.assertFalse(w.submit(OBS,b"fake"))
            w.pending.result(timeout=1)
            self.assertEqual(w.poll(11).state,"aligned_closure")
            second=replace(OBS,captured=11)
            self.assertTrue(w.submit(second,b"fake"))
            w.pending.result(timeout=1)
            w.poll(12)
            self.assertEqual(w.aligned_count,2)
        finally:
            w.close()
    def test_loopback_client(self):
        self.assertEqual(YOLOClient().base,"http://127.0.0.1:8001")
        with self.assertRaises(ValueError): YOLOClient(0)

if __name__=="__main__":
    unittest.main()
