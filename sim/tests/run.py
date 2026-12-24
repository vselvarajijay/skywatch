"""Exercise the checked-out replay using a local HTTP server on an available port."""

import os
import subprocess
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from archive import check_archive

TESTS = Path(__file__).resolve().parent
PROJECT = TESTS.parent


class QuietHandler(SimpleHTTPRequestHandler):
    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            # Changing scenes can cancel tile downloads already in progress.
            pass

    def log_request(self, code="-", size="-"):
        if str(code).startswith(("4", "5")):
            super().log_request(code, size)


def main():
    check_archive()
    # The original replay is not checked in; most of these tests drive its controls.
    subprocess.run([sys.executable, PROJECT / "src" / "build.py", "--full"], check=True)
    handler = partial(QuietHandler, directory=PROJECT)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        port = server.server_address[1]
        env = {**os.environ, "FLIGHTPATH_URL": f"http://127.0.0.1:{port}/openflightpath.html"}
        try:
            for args in [
                ["skywatch-sim.cjs"],
                ["orbit-math.cjs"],
                ["render-cadence.cjs"],
                ["ground-to-air.cjs"],
                ["flight-follow.cjs"],
                ["flight-views.cjs"],
                ["flight-deck.cjs"],
                ["aircraft-inspection.cjs"],
                ["iad.cjs"],
                ["fog.cjs"],
                ["fog-compare.cjs"],
                ["fog-volume.cjs"],
                ["promo.cjs"],
                ["terrain-renderer.cjs"],
                ["cockpit-scenery.cjs"],
                ["scenery.cjs", "chromium"],
                ["scenery.cjs", "webkit"],
                ["orbit-gestures.cjs", "chromium"],
                ["orbit-gestures.cjs", "webkit"],
                ["orbit-gestures.cjs", "webkit", "mobile"],
            ]:
                print("Running", *args, flush=True)
                subprocess.run(["node", *args], cwd=TESTS, env=env, check=True)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
