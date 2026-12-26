import sys, json, mediapipe as mp, numpy as np
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
img = mp.Image.create_from_file(sys.argv[1])
opt = vision.FaceLandmarkerOptions(base_options=python.BaseOptions(model_asset_path=(sys.argv[3] if len(sys.argv) > 3 else 'face_landmarker.task')), output_face_blendshapes=True, num_faces=1)
det = vision.FaceLandmarker.create_from_options(opt)
r = det.detect(img)
lm = r.face_landmarks[0]
pts = [[p.x, p.y, p.z] for p in lm]
json.dump({"w": img.width, "h": img.height, "pts": pts, "bs": {b.category_name: round(b.score,3) for b in r.face_blendshapes[0]}}, open(sys.argv[2], 'w'))
print(len(pts), img.width, img.height)
