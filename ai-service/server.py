import os
import socket

from offline import isolate

if __name__ == "__main__":
    listener = socket.create_server(
        ("127.0.0.1", int(os.getenv("VISION_PORT", "8010")))
    )
    isolate()
    import uvicorn

    from api import app

    uvicorn.Server(
        uvicorn.Config(app, access_log=False, loop="asyncio", limit_concurrency=10)
    ).run(sockets=[listener])
