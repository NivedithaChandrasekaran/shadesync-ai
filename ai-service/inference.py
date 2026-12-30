"""Run the three pinned tensors locally, without a graph runtime."""

from zipfile import ZipFile

import cv2
import numpy as np
from ai_edge_litert.interpreter import Interpreter

from weights import paths


class Model:
    def __init__(self, data):
        self.runner = Interpreter(model_content=data, num_threads=1)
        self.runner.allocate_tensors()
        self.input = self.runner.get_input_details()[0]["index"]
        self.outputs = [x["index"] for x in self.runner.get_output_details()]

    def __call__(self, frame):
        self.runner.set_tensor(self.input, frame[None].astype(np.float32))
        self.runner.invoke()
        return [self.runner.get_tensor(i)[0] for i in self.outputs]


class Models:
    def __init__(self):
        face, skin = paths()
        with ZipFile(face) as archive:
            self.detect = Model(archive.read("face_detector.tflite"))
            self.mesh = Model(archive.read("face_landmarks_detector.tflite"))
        with open(skin, "rb") as file:
            self.parse = Model(file.read())
        self.anchors = np.array(
            [
                [(x + 0.5) * stride, (y + 0.5) * stride]
                for stride, n in [(8, 2), (16, 6)]
                for y in range(128 // stride)
                for x in range(128 // stride)
                for _ in range(n)
            ]
        )

    def faces(self, rgb):
        h, w = rgb.shape[:2]
        scale = 128 / max(h, w)
        offset = (128 - np.array([w, h]) * scale) / 2
        small = cv2.warpAffine(
            rgb, np.array([[scale, 0, offset[0]], [0, scale, offset[1]]]), (128, 128)
        )
        boxes, scores = self.detect(small.astype(np.float32) / 127.5 - 1)
        scores = scores.ravel()
        centers = (boxes[:, :2] + self.anchors - offset) / scale
        size = boxes[:, 2:4] / scale
        rects = np.column_stack([centers - size / 2, size])
        indices = cv2.dnn.NMSBoxes(rects.tolist(), scores.tolist(), 0.2, 0.3)
        result = []
        for i in list(indices)[:5]:
            side = max(size[i]) * 1.55
            if side < 24:
                continue
            origin = centers[i] - side / 2
            factor = 256 / side
            crop = cv2.warpAffine(
                rgb,
                np.array(
                    [[factor, 0, -origin[0] * factor], [0, factor, -origin[1] * factor]]
                ),
                (256, 256),
            )
            mesh, presence, _ = self.mesh(crop.astype(np.float32) / 255)
            if presence.item() > 0.5:
                result.append(mesh.reshape(-1, 3)[:, :2] / factor + origin)
        return result

    def skin_mask(self, rgb):
        h, w = rgb.shape[:2]
        (logits,) = self.parse(cv2.resize(rgb, (256, 256)).astype(np.float32) / 255)
        return cv2.resize(
            (logits.argmax(axis=2) == 3).astype("uint8"),
            (w, h),
            interpolation=cv2.INTER_NEAREST,
        )
