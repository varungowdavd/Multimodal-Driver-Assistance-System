import io
import unittest
from types import SimpleNamespace
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app
from fastapi.testclient import TestClient
from PIL import Image


class FakeModel:
    # Synthetic testing labels, not actual checkpoint labels.
    names = {0: "synthetic_awake", 1: "synthetic_drowsy"}

    def __init__(self, empty=False, fail=False):
        self.empty = empty
        self.fail = fail
        self.last_call = None

    def predict(self, **kwargs):
        if self.fail:
            raise RuntimeError("Synthetic inference failure")
        self.last_call = kwargs
        image = kwargs["source"]
        box = SimpleNamespace(cls=[1], conf=[0.82], xyxy=[[1, 2, 10, 12]])
        return [SimpleNamespace(
            boxes=[] if self.empty else [box],
            orig_shape=(image.height, image.width),
            speed={"inference": 10.5},
        )]


def png():
    output = io.BytesIO()
    Image.new("RGB", (20, 15)).save(output, format="PNG")
    return output.getvalue()


class TestFatigueAPI(unittest.TestCase):
    def setUp(self):
        self.fake = FakeModel()
        self.client = TestClient(create_app(model_loader=lambda _: self.fake))
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def upload(self, data):
        return self.client.post("/predict", files={"file": ("test.png", data, "image/png")})

    def test_health(self):
        result = self.client.get("/health")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["classes"], {"0": "synthetic_awake", "1": "synthetic_drowsy"})

    def test_predict_contract(self):
        result = self.upload(png())
        self.assertEqual(result.status_code, 200, result.text)
        body = result.json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["image_shape"], {"width": 20, "height": 15})
        self.assertEqual(body["detections"][0]["class_name"], "synthetic_drowsy")
        self.assertEqual(body["detections"][0]["bbox"], {"x1": 1.0, "y1": 2.0, "x2": 10.0, "y2": 12.0})
        self.assertEqual(self.fake.last_call["device"], "cpu")

    def test_no_detection_is_not_alert(self):
        self.fake.empty = True
        result = self.upload(png())
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["detections"], [])

    def test_empty_file(self):
        self.assertEqual(self.upload(b"").status_code, 400)

    def test_missing_file(self):
        self.assertEqual(self.client.post("/predict").status_code, 422)

    def test_corrupt_image(self):
        self.assertEqual(self.upload(b"not an image").status_code, 422)

    def test_file_size_limit(self):
        with patch("app.MAX_IMAGE_BYTES", 32):
            self.assertEqual(self.upload(png()).status_code, 413)

    def test_pixel_limit(self):
        with patch("app.MAX_PIXELS", 100):
            self.assertEqual(self.upload(png()).status_code, 413)

    def test_unsupported_image_format(self):
        output = io.BytesIO()
        Image.new("RGB", (20, 15)).save(output, format="GIF")
        self.assertEqual(self.upload(output.getvalue()).status_code, 415)

    def test_model_unavailable(self):
        def broken_loader(_):
            raise FileNotFoundError()
        with TestClient(create_app(model_loader=broken_loader)) as client:
            self.assertEqual(client.get("/health").status_code, 503)
            self.assertEqual(client.post("/predict", files={"file": ("test.png", png(), "image/png")}).status_code, 503)

    def test_inference_error(self):
        self.fake.fail = True
        result = self.upload(png())
        self.assertEqual(result.status_code, 500)
        self.assertNotIn("Synthetic", result.text)


if __name__ == "__main__":
    unittest.main()
