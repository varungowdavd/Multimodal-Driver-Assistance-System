"""Stationary webcam demo client. No audio, GPS, streaming, or image files are saved."""
import argparse
import time

import httpx


def main():
    parser = argparse.ArgumentParser(description="DriveSense stationary webcam research demo")
    parser.add_argument("--url", default="http://127.0.0.1:8001")
    parser.add_argument("--list-classes", action="store_true")
    parser.add_argument("--drowsy-ids", nargs="+", type=int)
    parser.add_argument("--awake-ids", nargs="*", type=int, default=[])
    parser.add_argument("--camera", type=int, default=0)
    args = parser.parse_args()

    with httpx.Client(base_url=args.url.rstrip("/"), timeout=60) as client:
        try:
            response = client.get("/health")
            response.raise_for_status()
            classes = response.json()["classes"]
        except (httpx.HTTPError, KeyError, ValueError) as error:
            parser.exit(1, f"Model health check failed: {error}\n")
        print("Loaded checkpoint classes:", classes)
        if args.list_classes:
            return
        if not args.drowsy_ids:
            parser.error("Provide confirmed model class IDs with --drowsy-ids (and optionally --awake-ids).")
        if input("Confirm stationary test only, with camera consent. Type YES: ") != "YES":
            print("Cancelled")
            return

        import cv2
        camera = cv2.VideoCapture(args.camera)
        session_id = None
        try:
            if not camera.isOpened():
                print("Camera could not be opened. Close other camera apps and check permissions.")
                return
            response = client.post("/monitor/sessions", json={
                "drowsy_class_ids": args.drowsy_ids,
                "awake_class_ids": args.awake_ids,
                "min_confidence": 0.6,
            })
            response.raise_for_status()
            session_id = response.json()["session_id"]
            sequence = 0
            next_frame_at = 0.0
            label = "Waiting for first demo observation"
            last_event = None
            print("Stationary demo started. Press Q in the video window to exit.")
            while True:
                ok, frame = camera.read()
                if not ok:
                    raise RuntimeError("Camera read failed")
                if time.monotonic() >= next_frame_at:
                    sequence += 1
                    next_frame_at = time.monotonic() + 1.0
                    ok, jpg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
                    if not ok:
                        label = "Unknown: frame encode failed"
                    else:
                        response = client.post(
                            f"/monitor/sessions/{session_id}/frame",
                            params={"sequence": sequence},
                            files={"file": ("frame.jpg", jpg.tobytes(), "image/jpeg")},
                        )
                        response.raise_for_status()
                        result = response.json()
                        label = f"Demo: {result['state']} | {result['consecutive_drowsy']}/3 | events: {result['events_generated']}"
                        print(label)
                        if result["event"]:
                            last_event = time.monotonic()
                            print("DEMO EVENT:", result["event"])
                color = (0, 180, 255) if last_event and time.monotonic() - last_event < 3 else (230, 230, 230)
                cv2.rectangle(frame, (0, 0), (frame.shape[1], 62), (22, 22, 22), -1)
                cv2.putText(frame, label, (10, 25), cv2.FONT_HERSHEY_SIMPLEX, .5, color, 1, cv2.LINE_AA)
                cv2.putText(frame, "Stationary prototype only - Q to exit", (10, 48),
                            cv2.FONT_HERSHEY_SIMPLEX, .45, (200, 200, 200), 1, cv2.LINE_AA)
                cv2.imshow("DriveSense stationary demo", frame)
                if cv2.waitKey(1) & 0xff == ord("q"):
                    break
        except (httpx.HTTPError, RuntimeError) as error:
            print("Demo stopped:", error)
        except KeyboardInterrupt:
            print("Demo stopped")
        finally:
            camera.release()
            cv2.destroyAllWindows()
            if session_id:
                try:
                    client.delete(f"/monitor/sessions/{session_id}")
                except httpx.HTTPError:
                    print("Session cleanup unavailable; idle session will expire.")


if __name__ == "__main__":
    main()
