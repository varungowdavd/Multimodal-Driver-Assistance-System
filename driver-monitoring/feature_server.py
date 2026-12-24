"""Local read-only facial measurement API. No recording or remote access."""
from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from time import monotonic
from io import BytesIO
import argparse
import json
import math
import numpy as np
from PIL import Image, UnidentifiedImageError
from metrics import face_features, pose_angles, REQUIRED

MODEL=Path(__file__).resolve().parent/"models"/"face_landmarker.task"
MAX_BYTES=512*1024
MAX_PIXELS=1_000_000

class MediaPipeAnalyzer:
    def __init__(self,path=MODEL):
        import mediapipe as mp
        self.mp=mp
        self.tracker=mp.tasks.vision.FaceLandmarker.create_from_options(
            mp.tasks.vision.FaceLandmarkerOptions(
              base_options=mp.tasks.BaseOptions(model_asset_path=str(path)),
              running_mode=mp.tasks.vision.RunningMode.IMAGE,
              num_faces=2,output_facial_transformation_matrixes=True))
    def close(self):
        self.tracker.close()
    def analyze(self,image):
        mp=self.mp
        h,w=image.shape[:2]
        result=self.tracker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=image))
        faces=result.face_landmarks
        features=face_features(faces[0],w,h) if len(faces)==1 else None
        out={"face_count":len(faces),"features":None}
        if features:
            pts=faces[0]
            xs=[p.x*w for p in pts];ys=[p.y*h for p in pts]
            if not all(math.isfinite(v) for v in xs+ys):
                return out
            box=[max(0,min(xs)),max(0,min(ys)),min(w,max(xs)),min(h,max(ys))]
            pose=pose_angles(result.facial_transformation_matrixes[0]) if result.facial_transformation_matrixes else None
            out["features"]={"ear":features.ear,"mar":features.mar,
                "pose":pose,"face_box":box,
                "points":[[pts[i].x,pts[i].y] for i in sorted(REQUIRED)]}
        return out

def create_server(analyzer,port=8003):
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(4)
        def log_message(self,*args):
            pass
        def reply(self,status,data):
            body=json.dumps(data,allow_nan=False).encode()
            self.send_response(status)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        def permitted(self):
            return (self.headers.get("Host") in {
                f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}"}
                and not self.headers.get("Origin"))
        def do_GET(self):
            if not self.permitted():return self.reply(403,{"detail":"Local gateway only"})
            if self.path=="/":return self.reply(200,{"service":"DriveSense facial features"})
            if self.path=="/health":return self.reply(200,{"status":"healthy","service":"DriveSense facial features"})
            self.reply(404,{"detail":"Unknown endpoint"})
        def do_POST(self):
            if not self.permitted():return self.reply(403,{"detail":"Local gateway only"})
            if self.path!="/observe":return self.reply(404,{"detail":"Unknown endpoint"})
            if self.headers.get("Content-Type")!="image/jpeg":return self.reply(415,{"detail":"JPEG required"})
            try:
                length=int(self.headers.get("Content-Length",""))
            except ValueError:
                return self.reply(411,{"detail":"Content length required"})
            if not 0<length<=MAX_BYTES:return self.reply(413,{"detail":"Frame size limit exceeded"})
            try:
                raw=self.rfile.read(length)
                if len(raw)!=length:raise ValueError("Truncated frame")
                with Image.open(BytesIO(raw)) as img:
                    if img.format!="JPEG" or img.width*img.height>MAX_PIXELS:
                        raise ValueError("Invalid image dimensions or format")
                    rgb=np.ascontiguousarray(img.convert("RGB"))
            except (ValueError,OSError,UnidentifiedImageError,Image.DecompressionBombError):
                return self.reply(422,{"detail":"Invalid JPEG frame"})
            try:
                start=monotonic()
                out=analyzer.analyze(rgb)
                out.update(ok=True,image_shape={"width":int(rgb.shape[1]),"height":int(rgb.shape[0])},
                           inference_time_ms=(monotonic()-start)*1000)
                self.reply(200,out)
            except (BrokenPipeError,ConnectionResetError):
                pass
            except Exception:
                self.reply(500,{"detail":"Landmark inference failed"})
    return HTTPServer(("127.0.0.1",port),Handler)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=8003)
    args=parser.parse_args()
    if not MODEL.is_file():raise SystemExit("Missing Face Landmarker model; follow PHASE6.md")
    analyzer=MediaPipeAnalyzer()
    try:
        with create_server(analyzer,args.port) as server:
            print(f"DriveSense facial features ready on 127.0.0.1:{server.server_port}",flush=True)
            try:server.serve_forever()
            except KeyboardInterrupt:pass
    finally:analyzer.close()

if __name__=="__main__":
    main()
