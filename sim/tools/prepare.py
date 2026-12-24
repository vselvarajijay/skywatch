"""Run one data preparation stage with a consistent source-data directory."""
import argparse
import os
import subprocess
import sys
from workspace import TOOLS, cache_dir


def main():
    stages = {
        f"{path.parent.name}/{path.stem}": path
        for path in sorted(TOOLS.glob("*/*.py"))
        if path.stem != "encoding"
    }
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", nargs="?", choices=stages)
    parser.add_argument("arguments", nargs=argparse.REMAINDER)
    opts = parser.parse_args()
    if not opts.stage:
        print("\n".join(stages))
        return 0
    script = stages[opts.stage]
    env = os.environ.copy()
    env["FLIGHTPATH_CACHE"] = str(cache_dir(script.parent.name).parent)
    env["PYTHONPATH"] = os.pathsep.join(filter(None, (str(TOOLS), env.get("PYTHONPATH"))))
    return subprocess.call([sys.executable, str(script), *opts.arguments],
                           cwd=cache_dir(script.parent.name), env=env)


if __name__ == "__main__":
    raise SystemExit(main())
