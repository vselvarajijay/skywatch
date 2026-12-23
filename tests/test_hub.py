from datetime import date

import pytest

from skywatch import hub


def test_parse_days():
    assert hub.parse_days("2026-12-01") == [date(2026, 12, 1)]
    assert hub.parse_days("2026-11-30:2026-12-02") == [date(2026, 11, 30), date(2026, 12, 1), date(2026, 12, 2)]
    assert hub.parse_days(["2026-12-02", "2026-12-01:2026-12-02"]) == [date(2026, 12, 1), date(2026, 12, 2)]
    assert hub.parse_days(None) is None
    with pytest.raises(ValueError):
        hub.parse_days("2026-12-02:2026-12-01")


def test_unknown_region():
    with pytest.raises(ValueError):
        hub.download_data("xyz", ["2026-12-01"])
