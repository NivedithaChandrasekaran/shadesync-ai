"""Fetch only pinned MediaPipe assets. Check integrity again on service startup."""

from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

BASE = "https://storage.googleapis.com/mediapipe-models/"
FILES = {
    "face_landmarker/face_landmarker/float16/1/face_landmarker.task": "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    "image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite": "c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0",
}


def paths(download=False):
    root = Path(__file__).parent / "weights"
    root.mkdir(exist_ok=True)
    for key, expected in FILES.items():
        file = root / Path(key).name
        if download and not file.exists():
            with urlopen(BASE + key, timeout=60) as res:
                data = res.read(32 * 1024 * 1024)
            if sha256(data).hexdigest() != expected:
                raise ValueError("Unexpected model checksum")
            file.write_bytes(data)
        if sha256(file.read_bytes()).hexdigest() != expected:
            raise ValueError("Wrong model checksum for " + file.name)
        yield str(file)


if __name__ == "__main__":
    print(*paths(True), sep="\n")
