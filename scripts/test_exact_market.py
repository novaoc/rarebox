"""Offline replay of shelf market builders. Prices are fixture values, not current quotes."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build_op_prices as op
import build_riftbound_prices as rift

STAMP = "2026-12-16T20:06:25+0000"


def row(pid, market, subtype="Foil"):
    return {"productId": pid, "marketPrice": market, "midPrice": 99000, "subTypeName": subtype}


def card(pid, name, number="OP13-118"):
    return {"productId": pid, "name": name, "extendedData": [{"name": "Number", "value": number}]}


class ExactMarketTest(unittest.TestCase):
    def build(self, script, responses, expected=0):
        def fetch(url):
            if url.endswith("last-updated.txt"):
                return STAMP
            if "pricecharting.com/" in url:
                return json.dumps({"products": [{"consoleName": "One Piece", "productName": "Luffy OP13-118", "price1": "$9999"}]})
            name = url.rsplit("/", 1)[-1]
            result = responses[name]
            if isinstance(result, Exception):
                raise result
            return json.dumps(result if isinstance(result, dict) else {"results": result})

        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "asset.json"
            old = json.dumps({"stamp": STAMP, "prices": {"legacy": 123}})
            out.write_text(old)
            with patch.object(script, "OUT", out), patch.object(script, "fetch", fetch), patch.object(script.time, "sleep"):
                self.assertEqual(script.main(), expected)
            if expected:
                self.assertEqual(out.read_text(), old)
            return json.loads(out.read_text())

    def test_op_variants_and_guide_exclusion(self):
        result = self.build(op, {
            "groups": [{"name": "Carrying On His Will", "groupId": 24303, "abbreviation": "OP13"}],
            "products": [
                card(657400, "Monkey.D.Luffy (118)"),
                card(657401, "Monkey.D.Luffy (118) (Red Super Alternate Art)"),
                card(657402, "Monkey.D.Luffy (118) (Super Alternate Art)"),
                card(1, "Duplicate"), card(2, "Zero (SPR)"), card(3, "Two editions (Parallel)"),
            ],
            "prices": [row(657400, 6.11), row(657401, None), row(657402, 2280.05),
                       row(1, None), row(2, 0), row(3, 30), row(3, None, "Normal")],
        })
        self.assertEqual(result["market"], {"OP13-118|super-alternate-art": 2280.05, "OP13-118|sp": 0})
        self.assertEqual(result["prices"]["OP13-118|red-super-alternate-art"], 9999)
        self.assertEqual(result["stamp"], STAMP)

    def test_failed_group_retains_last_file(self):
        for bad in [OSError("offline"), {"success": False, "results": []}, {"totalItems": 4, "results": []}]:
            with self.subTest(bad=bad):
                self.build(op, {"groups": [{"groupId": 1}], "products": [card(1, "Luffy")], "prices": bad}, expected=1)

    def test_riftbound_separate_finishes(self):
        result = self.build(rift, {
            "groups": [{"name": "Origins", "groupId": 24344}],
            "prices": [row(i, 1) for i in range(500)] + [
                row(653101, 201.12), row(653102, 4330.77), row(600, None, "Normal"), row(600, 0),
                row(601, 22), row(601, 9), row(602, -1), row(603, False)],
        })
        self.assertEqual(result["market"]["653102"], {"foil": 4330.77})
        self.assertEqual(result["market"]["600"], {"normal": None, "foil": 0})
        self.assertEqual(result["prices"]["600"]["normal"], 99000)
        for pid in ("601", "602", "603"):
            self.assertIsNone(result["market"][pid]["foil"])


if __name__ == "__main__":
    unittest.main()
