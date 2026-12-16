"""Offline tests. Do not contact PriceCharting."""
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import call, patch

import build_op_jp_prices as jp


class JapaneseShardTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.out = Path(folder.name) / "prices.json"
        self.idx = Path(folder.name) / "index.json"
        self.idx.write_text(json.dumps({"cards": {"OP01": [
            {"number": f"OP01-{i:03}"} for i in (1, 2, 13, 15)
        ]}}))
        self.old = json.dumps({
            "stamp": "2026-08-08",
            "prices": {"OP01-001|": 4, "OP01-002|": 5, "OP01-013|": 1,
                       "OP01-013|parallel": 40, "OP01-015|": 7},
            "updated": {"OP01-002|": "2026-08-07", "OP01-013|parallel": "2026-08-08"},
        })
        self.out.write_text(self.old)

    def refresh(self, results):
        with patch.multiple(jp, OUT=self.out, INDEX=self.idx, THROTTLE=0), \
                patch.object(jp, "datetime") as clock, \
                patch.object(jp, "lookup", side_effect=results) as lookup:
            clock.now.return_value = datetime(2026, 12, 16, tzinfo=timezone.utc)
            result = jp.main()
            # A fixed date and card list must always choose these two numbers,
            # regardless of the runner's randomized Python hash seed.
            self.assertEqual(lookup.call_args_list, [call("OP01-013"), call("OP01-015")])
            return result

    def test_only_successful_lookups_receive_dates(self):
        self.assertEqual(self.refresh([{"OP01-013|": 2}, {}]), 0)
        data = json.loads(self.out.read_text())
        self.assertEqual(data["stamp"], "2026-12-16")
        self.assertEqual(data["updated"], {
            "OP01-002|": "2026-08-07", "OP01-013|": "2026-12-16",
        })
        self.assertEqual(data["prices"], {
            "OP01-001|": 4, "OP01-002|": 5, "OP01-013|": 2, "OP01-015|": 7,
        })

    def test_zero_hits_leave_old_file_unchanged(self):
        self.assertEqual(self.refresh([{}, {}]), 1)
        self.assertEqual(self.out.read_text(), self.old)

    def test_block_after_a_hit_preserves_the_entire_file(self):
        self.assertEqual(self.refresh([{"OP01-013|": 2}, jp.Blocked()]), 1)
        self.assertEqual(self.out.read_text(), self.old)

    def test_legacy_prices_never_inherit_global_refresh_date(self):
        old = json.loads(self.old)
        del old["updated"]
        self.out.write_text(json.dumps(old))
        self.assertEqual(self.refresh([{}, {"OP01-015|": 8}]), 0)
        self.assertEqual(json.loads(self.out.read_text())["updated"], {"OP01-015|": "2026-12-16"})

    def test_only_finite_prices(self):
        for value in ("Infinity", "NaN", "-1", None):
            self.assertIsNone(jp.parse_price(value))
        self.assertEqual(jp.parse_price("$0.00"), 0)


if __name__ == "__main__":
    unittest.main()
