import unittest
from types import SimpleNamespace
import numpy as np
from metrics import Features, TemporalMetrics, eye_ratio, face_features, pose_angles

class TestFeatures(unittest.TestCase):
    def test_eye_ratio(self):
        points={i:p for i,p in enumerate([(0,0),(5,3),(15,3),(20,0),(15,-3),(5,-3)])}
        self.assertAlmostEqual(eye_ratio(points,range(6)),.3)
    def test_missing_geometry(self):
        self.assertIsNone(face_features([],640,480))
        points=[SimpleNamespace(x=.5,y=.5) for _ in range(478)]
        self.assertIsNone(face_features(points,640,480))
    def test_out_of_frame(self):
        points=[SimpleNamespace(x=1.1,y=.5) for _ in range(478)]
        self.assertIsNone(face_features(points,640,480))
    def test_pose_identity_and_invalid(self):
        self.assertEqual(pose_angles(np.eye(4)),(0.,0.,0.))
        self.assertIsNone(pose_angles(np.zeros((4,4))))
        self.assertIsNone(pose_angles(np.eye(3)))
        self.assertIsNone(pose_angles(np.diag([-1.,1.,1.,1.])))
    def test_pose_rotation(self):
        a=np.eye(4)
        a[:3,:3]=[[0,-1,0],[1,0,0],[0,0,1]]
        self.assertAlmostEqual(pose_angles(a)[2],90)
    def test_blink(self):
        s=TemporalMetrics()
        s.observe(0,Features(.3,.1))
        s.observe(.1,Features(.1,.1))
        self.assertEqual(s.observe(.25,Features(.3,.1))["blinks_60s"],1)
        self.assertEqual(s.observe(62,Features(.3,.1))["blinks_60s"],0)
    def test_gap_and_unknown_do_not_bridge(self):
        for missing in [None,Features(float("nan"),.1)]:
            s=TemporalMetrics()
            s.observe(0,Features(.1,.8))
            self.assertEqual(s.observe(.1,missing)["state"],"unknown")
            self.assertEqual(s.observe(.2,Features(.3,.1))["blinks_60s"],0)
            s.observe(.3,Features(.1,.8))
            self.assertEqual(s.observe(2,Features(.3,.1))["mouth_events_60s"],0)
    def test_duration_event(self):
        s=TemporalMetrics()
        for t in [0,.3,.6,.9,1.2]:
            v=s.observe(t,Features(.1,.8))
        self.assertAlmostEqual(v["mouth_open_seconds"],1.2)
        self.assertEqual(s.observe(1.3,Features(.3,.1))["mouth_events_60s"],1)
    def test_bad_time(self):
        s=TemporalMetrics()
        s.observe(1,None)
        with self.assertRaises(ValueError):s.observe(1,None)
        with self.assertRaises(ValueError):s.observe(float("nan"),None)

if __name__ == "__main__":
    unittest.main()
