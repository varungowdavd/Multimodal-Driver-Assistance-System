"""Test the actual loopback HTTP client with a fake inference server."""
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from fusion import YOLOClient

class Handler(BaseHTTPRequestHandler):
    posted = None
    def log_message(self,*args):
        pass
    def reply(self,data):
        encoded=json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)
    def do_GET(self):
        if self.path=="/":
            self.reply({"service":"DriveSense fatigue detection"})
        elif self.path=="/health":
            self.reply({"status":"healthy","classes":{"0":"awake","1":"drowsy"}})
        else:
            self.send_error(404)
    def do_POST(self):
        if self.path!="/predict":
            self.send_error(404)
            return
        Handler.posted=(self.headers["Content-Type"],self.rfile.read(int(self.headers["Content-Length"])))
        self.reply({"ok":True,"detections":[]})

class TestHTTP(unittest.TestCase):
    def test_identity_health_and_multipart(self):
        server=ThreadingHTTPServer(("127.0.0.1",0),Handler)
        worker=threading.Thread(target=server.serve_forever,daemon=True)
        worker.start()
        try:
            client=YOLOClient(server.server_port)
            self.assertEqual(client.check(),{"0":"awake","1":"drowsy"})
            self.assertTrue(client.predict(b"synthetic-jpeg")["ok"])
            kind,body=Handler.posted
            self.assertTrue(kind.startswith("multipart/form-data; boundary="))
            self.assertIn(b'name="file"; filename="frame.jpg"',body)
            self.assertIn(b"synthetic-jpeg",body)
        finally:
            server.shutdown()
            server.server_close()
            worker.join()

if __name__=="__main__":
    unittest.main()
