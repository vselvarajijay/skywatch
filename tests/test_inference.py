"""End to end on the released weights and the one-day sample (downloads about 220 MB once)."""
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import polars as pl
import pytest
import torch

from skywatch import hub
from skywatch import inference as sw


@pytest.fixture(scope="module")
def model():
    hub.verify_model(hub.download_model())
    return sw.load(device="cpu")


@pytest.fixture(scope="module")
def batch(model):
    region_dir, region, day = hub.download_sample()
    ds = sw.dataset(model, region, region_dir, days=[day])
    assert len(ds) == 85
    return sw.collate([ds[0], ds[40]])


def test_embeddings(model, batch):
    w = sw.embed_windows(model, batch)
    assert w["window"].shape == (2, 12, 384) and w["predicted"].shape == (2, 4, 384)
    e = sw.aircraft_embeddings(model, batch)
    m = int(batch["mask"][:, model.K - 1].sum())
    assert e["embedding"].shape == (m, 384)
    assert torch.isfinite(e["embedding"]).all()


def test_forecasts_beat_straight_line(model, batch):
    f = sw.own_forecasts(model, batch)
    sel = batch["mask"][:, model.K - 1]
    true, ok = batch["fut_true"][sel], batch["fut_ok"][sel]
    k = ok[:, 2] & f["fresh"]                       # 5 minutes ahead
    assert k.sum() > 20
    em = (f["displacement"][k, 2, :2] - true[k, 2, :2]).norm(dim=-1).median()
    ed = (f["dead_reckoning"][k, 2, :2] - true[k, 2, :2]).norm(dim=-1).median()
    assert em < ed
    assert torch.allclose(f["outcome"].sum(-1), torch.ones(()), atol=1e-4)


def test_preprocess_reproduces_published_shard(tmp_path):
    raw = hub.download_raw()
    (tmp_path / "data" / "raw").mkdir(parents=True)
    shutil.copytree(raw, tmp_path / "data" / "raw" / "sea")
    cfg = Path(__file__).resolve().parents[1] / "examples" / "data_sea.yaml"
    subprocess.run([sys.executable, "-m", "skywatch.preprocess", str(cfg), "--workers", "2"], cwd=tmp_path, check=True)
    mine = tmp_path / "data" / "prepared" / "sea" / "shards" / "2026-12-01"
    published, _, day = hub.download_sample()
    theirs = published / "shards" / str(day)
    assert np.array_equal(np.load(mine / "tokens.npy"), np.load(theirs / "tokens.npy"))
    for f in ("tokens", "windows", "events"):
        assert pl.read_parquet(mine / f"{f}.parquet").equals(pl.read_parquet(theirs / f"{f}.parquet"))
