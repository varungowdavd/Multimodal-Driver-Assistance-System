"""DriveSense local fatigue-inference API (research prototype)."""
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
import logging
import os

from fastapi import FastAPI, File, HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError
import io
from monitoring import SessionRegistry, install_monitor_routes

logger = logging.getLogger("drivesense.fatigue")
BASE_DIR = Path(__file__).resolve().parent
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 20_000_000
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


def load_model(path):
    # Only use a checkpoint whose provenance and permission you have verified.
    from ultralytics import YOLO
    if not path.is_file():
        raise FileNotFoundError("The configured fatigue model is missing")
    model = YOLO(str(path))
    if model.task != "detect":
        raise ValueError("A YOLO detection checkpoint is required")
    return model


def class_names(model):
    names = model.names
    if isinstance(names, dict):
        return {int(key): str(value) for key, value in names.items()}
    return {index: str(name) for index, name in enumerate(names)}


def decode_image(data):
    if not data:
        raise HTTPException(400, "Empty image")
    try:
        with Image.open(io.BytesIO(data)) as original:
            if original.format not in ALLOWED_FORMATS:
                raise HTTPException(415, "Only JPEG, PNG and WebP images are supported")
            if original.width * original.height > MAX_PIXELS:
                raise HTTPException(413, "Image pixel limit exceeded")
            original.load()
            return original.convert("RGB")
    except HTTPException:
        raise
    except Image.DecompressionBombError:
        raise HTTPException(413, "Image pixel limit exceeded")
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError):
        raise HTTPException(422, "Invalid or corrupt image")


def create_app(model_loader=load_model, model_path=None):
    path = Path(model_path or os.getenv("DRIVESENSE_MODEL_PATH", BASE_DIR / "best.pt")).resolve()

    @asynccontextmanager
    async def lifespan(app):
        app.state.model = None
        app.state.labels = {}
        app.state.inference_lock = Lock()
        app.state.monitors = SessionRegistry()
        try:
            model = model_loader(path)
            labels = class_names(model)
            if not labels:
                raise ValueError("Checkpoint has no labels")
            app.state.model = model
            app.state.labels = labels
            logger.info("Fatigue detection checkpoint loaded (CPU): %s", labels)
        except Exception:
            logger.exception("Fatigue model startup failed; inference will return HTTP 503")
        yield
        app.state.model = None

    app = FastAPI(title="DriveSense Fatigue Detection", version="0.2.0", lifespan=lifespan)

    @app.get("/")
    def index():
        return {"service": "DriveSense fatigue detection", "mode": "research prototype"}

    @app.get("/health")
    def health():
        if app.state.model is None:
            raise HTTPException(503, "Model not loaded; inspect server logs")
        return {"status": "healthy", "device": "cpu", "classes": app.state.labels}

    @app.post("/predict")
    def predict(file: UploadFile = File(...)):
        try:
            if app.state.model is None:
                raise HTTPException(503, "Model not loaded")
            data = file.file.read(MAX_IMAGE_BYTES + 1)
            if len(data) > MAX_IMAGE_BYTES:
                raise HTTPException(413, "Image exceeds 8 MiB")
            image = decode_image(data)
            try:
                with app.state.inference_lock:
                    results = app.state.model.predict(source=image, imgsz=640, device="cpu", save=False, verbose=False)
                    result = results[0]
                    if result.boxes is None:
                        raise ValueError("Expected object detection boxes")
                    detections = []
                    for box in result.boxes:
                        class_id = int(box.cls[0])
                        x1, y1, x2, y2 = [float(v) for v in box.xyxy[0]]
                        detections.append({
                            "class_id": class_id,
                            "class_name": app.state.labels[class_id],
                            "confidence": float(box.conf[0]),
                            "bbox": {"x1": x1, "y1": y1, "x2": x2, "y2": y2},
                        })
                    return {
                        "detections": detections,
                        "image_shape": {"width": result.orig_shape[1], "height": result.orig_shape[0]},
                        "inference_time_ms": float(result.speed.get("inference") or 0),
                        "ok": True,
                    }
            except Exception:
                logger.exception("Fatigue inference failed")
                raise HTTPException(500, "Inference failed; inspect server logs")
            finally:
                image.close()
        finally:
            file.file.close()

    install_monitor_routes(app, predict)
    return app


app = create_app()
