"""Offline coverage for missing metadata and exact-printing guards."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import build_ygo_prices as builder


class YugiohPricesTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.out, self.cache = root / "ygo.json", root / "products.json"
        self.out.write_text('{"stamp":"new","prices":{"old":100}}')
        self.cache.write_text('{"24707":{}}')
        self.enterContext(patch.multiple(builder, OUT=self.out, PRODUCTS_CACHE=self.cache,
                                         MIN_MARKET_KEYS=1, fetch=self.fetch))
        self.enterContext(patch.object(builder.time, "sleep"))
        self.failure = None
        self.requests = []
        self.products, self.rows = [], []

    def add(self, pid, code, rarity, market):
        self.products.append({"productId": pid, "extendedData": [
            {"name": "Number", "value": code}, {"name": "Rarity", "value": rarity}]})
        self.rows.append({"productId": pid, "marketPrice": market, "midPrice": 6500})

    def fetch(self, url):
        self.requests.append(url)
        if self.failure and url.endswith(self.failure):
            raise OSError("offline")
        if url.endswith("last-updated.txt"):
            return b"new"
        if url.endswith("cardsets.php"):
            return b"[]"
        data = {"groups": [{"groupId": 24707, "name": "Magnificent Monsters"}],
                "products": self.products, "prices": self.rows}
        return json.dumps({"results": data[url.rsplit("/", 1)[-1]]}).encode()

    def test_empty_cache_retries_without_guessing_rare_printings(self):
        self.add(714622, "MAMO-EN012", "Grand Master Rare", None)
        self.add(714666, "MAMO-EN012", "Starlight Rare", 99.98)
        self.add(714723, "MAMO-EN012", "Ultra Rare", 0.47)
        self.add(714724, "MAMO-EN012", "Ultra Rare", 25)
        self.add(7, "ZERO", "Rare", 0)
        self.add(8, "TWO", "Rare", 11)
        self.rows.append({"productId": 8, "marketPrice": None})
        self.assertEqual(builder.main(), 0)
        self.assertEqual(len(json.loads(self.cache.read_text())["24707"]), 6)
        d = json.loads(self.out.read_text())
        self.assertEqual(d["market"], {"magnificent-monsters|MAMO-EN012|starlight-rare": 99.98,
                                       "magnificent-monsters|ZERO|rare": 0})
        self.assertEqual(d["prices"], {**d["market"], "magnificent-monsters|ZERO": 0})
        self.requests.clear()
        self.assertEqual(builder.main(), 0)
        self.assertEqual(len(self.requests), 1)

    def test_partial_download_or_missing_coverage_keeps_old_files(self):
        self.add(1, "ONE", "Rare", 3)
        before = self.out.read_bytes(), self.cache.read_bytes()
        for self.failure in ["/products", "/prices", None]:
            if not self.failure:
                self.rows = []
            self.assertEqual(builder.main(), 1)
            self.assertEqual((self.out.read_bytes(), self.cache.read_bytes()), before)


if __name__ == "__main__":
    unittest.main()
