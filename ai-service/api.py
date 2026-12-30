import os
import secrets

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, FiniteFloat
from skimage.color import deltaE_ciede2000

from fastapi.responses import Response
from render import render
from vision import TYPES, Engine, Retake, decode

key = os.environ["VISION_TOKEN"]
if len(key) < 32:
    raise RuntimeError("Set a private VISION_TOKEN of at least 32 characters.")
engine = Engine()
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
busy = False


@app.middleware("http")
async def authorize(req: Request, next_handler):
    from fastapi.responses import JSONResponse

    if not secrets.compare_digest(
        req.headers.get("authorization", "").encode(), ("Bearer " + key).encode()
    ):
        return JSONResponse({}, status_code=403)
    response = await next_handler(req)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/health/ready")
async def ready():
    return {"ready": True}


@app.post("/v1/analyze")
async def analyze(req: Request):
    return await process(req, lambda rgb, profile: engine.analyze(rgb, profile))


@app.post("/v1/render")
async def preview(req: Request, light: float, a: float, b: float, coverage: float):
    if not (
        0 <= light <= 100
        and -160 <= a <= 160
        and -160 <= b <= 160
        and 0 <= coverage <= 1
    ):
        raise HTTPException(422, "Invalid shade or coverage.")
    png = await process(
        req, lambda rgb, profile: render(engine, rgb, profile, (light, a, b), coverage)
    )
    return Response(content=png, media_type="image/png")


async def process(req: Request, operation):
    global busy
    mime = req.headers.get("content-type")
    if mime not in TYPES:
        raise HTTPException(415, "Unsupported image.")
    if busy:
        raise HTTPException(503, "Busy")
    busy = True
    try:
        data = bytearray()
        async for chunk in req.stream():
            if len(data) + len(chunk) > 10 * 1024**2:
                raise HTTPException(413, "Photo too large.")
            data.extend(chunk)
        return await run_in_threadpool(lambda: operation(*decode(data, mime)))
    except Retake as err:
        raise HTTPException(422, str(err)) from None
    finally:
        busy = False


Lab = tuple[FiniteFloat, FiniteFloat, FiniteFloat]


class Batch(BaseModel):
    target: Lab
    swatches: list[Lab] = Field(min_length=1, max_length=1000)


@app.post("/v1/distances")
async def distances(batch: Batch):
    return deltaE_ciede2000(np.array(batch.swatches), np.array([batch.target])).tolist()
