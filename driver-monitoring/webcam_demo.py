"""Local stationary preview. No frames are saved or transmitted."""
import argparse
from pathlib import Path
from time import monotonic
import cv2
import mediapipe as mp
from metrics import face_features, pose_angles, TemporalMetrics, REQUIRED

MODEL = Path(__file__).resolve().parent / "models" / "face_landmarker.task"

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--camera", type=int, default=0)
    parser.add_argument("--check", action="store_true", help="Load model, test a blank image, do not open camera")
    args = parser.parse_args()
    if not MODEL.is_file():
        raise SystemExit("Model missing. Follow PHASE6.md to download face_landmarker.task.")
    options = mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL)),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_faces=2,
        output_facial_transformation_matrixes=True)
    reference = "DriveSense | Experimental facial features"
    with mp.tasks.vision.FaceLandmarker.create_from_options(options) as tracker:
        if args.check:
            import numpy as np
            image = mp.Image(image_format=mp.ImageFormat.SRGB,
                             data=np.zeros((480,640,3), dtype=np.uint8))
            result = tracker.detect_for_video(image, 0)
            print("MediaPipe:", mp.__version__, "OpenCV:", cv2.__version__)
            print("Model loaded; blank-frame faces:", len(result.face_landmarks))
            print("Setup check complete.")
            return
        print("Stationary research preview only. Press Q or Esc to stop.")
        cap = cv2.VideoCapture(args.camera)
        if not cap.isOpened():
            cap.release()
            raise SystemExit("Cannot open camera. Close the desktop app and other webcam clients.")
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
        stats = TemporalMetrics()
        start = monotonic()
        last_ms = -1
        try:
            while True:
                ok, frame = cap.read()
                if not ok:
                    print("Camera frame unavailable; stopping preview.")
                    break
                h,w = frame.shape[:2]
                if w > 640:
                    frame = cv2.resize(frame, (640, round(h * 640/w)))
                    h,w = frame.shape[:2]
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                ts = max(last_ms+1, int((monotonic()-start)*1000))
                last_ms = ts
                result = tracker.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), ts)
                faces = result.face_landmarks
                feats = face_features(faces[0],w,h) if len(faces)==1 else None
                pose = pose_angles(result.facial_transformation_matrixes[0]) if feats and result.facial_transformation_matrixes else None
                state = stats.observe(ts/1000, feats)
                if feats:
                    for i in REQUIRED:
                        p = faces[0][i]
                        cv2.circle(frame,(round(p.x*w),round(p.y*h)),2,(255,218,70),-1)
                panel = cv2.copyMakeBorder(frame,0,144,0,0,cv2.BORDER_CONSTANT,value=(28,38,54))
                lines = [
                    "EXPERIMENTAL | stationary demo | Q/Esc to exit",
                    f"EAR {feats.ear:.3f}    MAR {feats.mar:.3f}" if feats else ("UNKNOWN: multiple faces" if len(faces)>1 else "UNKNOWN: no usable face"),
                    f"Eye closed {state['eye_closed_seconds']:.2f}s | Mouth open {state['mouth_open_seconds']:.2f}s" if feats else "Duration: unavailable",
                    f"Blinks (60s): {state['blinks_60s']} | Mouth-open events (60s): {state['mouth_events_60s']}",
                    f"Pose X/Y/Z: {pose[0]:.1f} / {pose[1]:.1f} / {pose[2]:.1f} deg" if pose else "Pose: unavailable"
                ]
                for i,line in enumerate(lines):
                    cv2.putText(panel,line,(10,h+25+25*i),cv2.FONT_HERSHEY_SIMPLEX,.43,(220,231,245),1,cv2.LINE_AA)
                cv2.imshow(reference,panel)
                key = cv2.waitKey(1) & 0xff
                if key in (ord("q"),ord("Q"),27) or cv2.getWindowProperty(reference,cv2.WND_PROP_VISIBLE)<1:
                    break
        finally:
            cap.release()
            cv2.destroyAllWindows()

if __name__=="__main__":
    main()
