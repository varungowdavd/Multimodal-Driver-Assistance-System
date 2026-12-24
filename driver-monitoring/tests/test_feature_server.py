import io
import json
import threading
import unittest
from urllib.request import urlopen,Request
from urllib.error import HTTPError
from PIL import Image
from feature_server import create_server,MAX_BYTES

class Fake:
    def analyze(self,img):
        return {"face_count":1,"features":{"ear":.3,"mar":.1,"pose":[1,2,3],"face_box":[0,0,10,10],"points":[]}}
class Tests(unittest.TestCase):
    def setUp(self):
        self.server=create_server(Fake(),0)
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
        self.url="http://127.0.0.1:"+str(self.server.server_port)
    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.thread.join()
    def test_health(self):
        self.assertEqual(json.load(urlopen(self.url+"/health"))["status"],"healthy")
    def test_jpeg(self):
        image=io.BytesIO()
        Image.new("RGB",(40,30)).save(image,"JPEG")
        r=json.load(urlopen(Request(self.url+"/observe",image.getvalue(),{"Content-Type":"image/jpeg"})))
        self.assertEqual(r["image_shape"],{"width":40,"height":30})
        self.assertEqual(r["features"]["ear"],.3)
    def test_invalid(self):
        for content,kind,status in [(b"bad","image/jpeg",422),(b"bad","text/plain",415)]:
            with self.assertRaises(HTTPError) as ctx:urlopen(Request(self.url+"/observe",content,{"Content-Type":kind}))
            self.assertEqual(ctx.exception.code,status)
    def test_origin(self):
        with self.assertRaises(HTTPError) as ctx:urlopen(Request(self.url+"/health",headers={"Origin":"https://example.com"}))
        self.assertEqual(ctx.exception.code,403)
if __name__=="__main__":unittest.main()
