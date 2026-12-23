import unittest
from unittest.mock import patch
from uuid import UUID
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import create_app
from monitoring import MonitorSession, SessionRegistry, SessionRequest, MAX_SESSIONS
from test_api import FakeModel, png

D = [{"class_id": 1, "confidence": 0.9}]
A = [{"class_id": 0, "confidence": 0.9}]


def fresh():
    return MonitorSession({1}, {0}, 0.6, 0.0)


class MonitorStateTests(unittest.TestCase):
    def test_third_drowsy_observation_triggers_once(self):
        s = fresh()
        self.assertIsNone(s.observe(1, 1, D))
        self.assertIsNone(s.observe(2, 2, D))
        self.assertEqual(s.observe(3, 3, D)["type"], "fatigue_demo")
        self.assertIsNone(s.observe(4, 4, D))
        self.assertEqual(s.total_events, 1)

    def test_unknown_and_awake_reset_streak(self):
        s = fresh()
        s.observe(1, 1, D)
        s.observe(2, 2, D)
        s.observe(3, 3, [])
        self.assertEqual(s.streak, 0)
        self.assertEqual(s.state, "unknown")
        s.observe(4, 4, A)
        self.assertEqual(s.state, "awake")
        self.assertIsNone(s.observe(5, 5, D))

    def test_mixed_or_low_confidence_is_unknown(self):
        s = fresh()
        self.assertEqual(s.classify(A + D), "unknown")
        self.assertEqual(s.classify([{"class_id": 1, "confidence": 0.1}]), "unknown")
        self.assertEqual(s.classify([{"class_id": 9, "confidence": 1}]), "unknown")

    def test_sequence_skip_and_time_gap_reset_streak(self):
        s = fresh()
        s.observe(1, 1, D)
        s.observe(2, 2, D)
        self.assertIsNone(s.observe(4, 3, D))
        self.assertEqual(s.streak, 1)
        self.assertIsNone(s.observe(5, 15, D))
        self.assertEqual(s.streak, 1)

    def test_duplicate_and_too_fast_do_not_mutate(self):
        s = fresh()
        s.observe(1, 1, D)
        for seq, now, code in [(1, 2, 409), (2, 1.1, 429)]:
            with self.assertRaises(HTTPException) as error:
                s.observe(seq, now, D)
            self.assertEqual(error.exception.status_code, code)
            self.assertEqual(s.streak, 1)
            self.assertEqual(s.last_sequence, 1)

    def test_unknown_never_rearms_latch(self):
        s = fresh()
        for i in (1, 2, 3):
            s.observe(i, i, D)
        s.observe(4, 4, [])
        for i in (5, 6, 7):
            self.assertIsNone(s.observe(i, i+30, D))
        self.assertTrue(s.latched)

    def test_awake_rearms_but_cooldown_limits_events(self):
        s = fresh()
        for i in (1, 2, 3):
            s.observe(i, i, D)
        s.observe(4, 4, A)
        for i in (5, 6, 7):
            self.assertIsNone(s.observe(i, i, D))
        s.observe(8, 15, D)
        self.assertIsNotNone(s.observe(9, 23, D))
        self.assertEqual(s.total_events, 2)

    def test_failure_resets_streak_without_rearming(self):
        s = fresh()
        s.observe(1, 1, D)
        s.clear_streak_after_failure()
        self.assertEqual(s.streak, 0)
        self.assertEqual(s.state, "unknown")

    def test_session_expiry_and_capacity(self):
        registry = SessionRegistry()
        request = SessionRequest(drowsy_class_ids=[1])
        with patch("monitoring.monotonic", return_value=0):
            ids = [registry.create(request, {1: "drowsy"})[0] for _ in range(MAX_SESSIONS)]
            with self.assertRaises(HTTPException) as error:
                registry.create(request, {1: "drowsy"})
            self.assertEqual(error.exception.status_code, 429)
        with patch("monitoring.monotonic", return_value=601):
            registry.create(request, {1: "drowsy"})
            with self.assertRaises(HTTPException) as error:
                with registry.use(ids[0]):
                    pass
            self.assertEqual(error.exception.status_code, 404)


class MonitorAPITests(unittest.TestCase):
    def setUp(self):
        self.fake = FakeModel()
        self.client = TestClient(create_app(model_loader=lambda _: self.fake))
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)
        self.root = "/monitor/sessions"

    def session(self):
        r = self.client.post(self.root, json={"drowsy_class_ids":[1], "awake_class_ids":[0]})
        self.assertEqual(r.status_code, 201, r.text)
        return r.json()["session_id"]

    def frame(self, sid, seq, now, data=None):
        with patch("monitoring.monotonic", return_value=now):
            return self.client.post(f"{self.root}/{sid}/frame?sequence={seq}",
                                    files={"file": ("test.png", png() if data is None else data, "image/png")})

    def test_session_api_event_and_isolation(self):
        # Use monotonic clock values relative to session start.
        import time
        sid, other = self.session(), self.session()
        start = time.monotonic()
        for i in range(1, 4):
            body = self.frame(sid, i, start+i).json()
            self.assertEqual(body["consecutive_drowsy"], i)
            self.assertEqual(body["event"] is not None, i == 3)
        self.assertEqual(self.client.get(f"{self.root}/{other}").json()["events_generated"], 0)
        self.assertEqual(self.client.delete(f"{self.root}/{sid}").status_code, 200)
        self.assertEqual(self.client.get(f"{self.root}/{sid}").status_code, 404)

    def test_invalid_label_mapping(self):
        for payload in [{"drowsy_class_ids":[0], "awake_class_ids":[0]},
                        {"drowsy_class_ids":[99]}, {"drowsy_class_ids":[]}]:
            self.assertEqual(self.client.post(self.root, json=payload).status_code, 422)

    def test_frame_failure_breaks_run_and_duplicate_rejected(self):
        import time
        sid = self.session()
        now = time.monotonic()
        self.assertEqual(self.frame(sid, 1, now+1).status_code, 200)
        self.assertEqual(self.frame(sid, 1, now+2).status_code, 409)
        self.assertEqual(self.frame(sid, 2, now+3, b"corrupt").status_code, 422)
        result = self.frame(sid, 3, now+4).json()
        self.assertEqual(result["consecutive_drowsy"], 1)
        self.assertIsNone(result["event"])


if __name__ == "__main__":
    unittest.main()
