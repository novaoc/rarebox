import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build_en_prices as builder


class EnglishPricesTest(unittest.TestCase):
    def run_pull(self, *, failed=False, empty_map=False, early_printings=False):
        # Fixture contains both 30C sets with *the same* card number.
        # Any accidental abbreviation-only join drops one of the two prices.
        sets = [{"id": f"s{i}", "ptcgoCode": f"CODE{i}"} for i in range(55)]
        sets += [{"id": sid, "ptcgoCode": "30C"} for sid in ("me55", "me55c")]
        history = {str(i): f"s{i}" for i in range(55)} if not empty_map else {}
        groups = [{"groupId": gid, "abbreviation": "30C"} for gid in (24722, 24837)]

        def fetch(url):
            if url == "https://tcgcsv.com/last-updated.txt":
                return "new"
            if url == builder.PKM_SETS and url.startswith("https://raw.githubusercontent.com/"):
                return json.dumps(sets)
            if url == builder.HIST_GROUPS:
                return json.dumps({"3": history})
            if url == f"{builder.TCGCSV}/3/groups":
                return json.dumps({"results": groups})
            if url.endswith("/products"):
                return json.dumps({"results": [
                    {"productId": 1, "name": "Pikachu",
                     "extendedData": [{"name": "Number", "value": "001/128"}]}
                ]})
            if url.endswith("/prices"):
                if early_printings and "/24722/" in url:
                    return json.dumps({"results": [
                        {"productId": 1, "subTypeName": "1st Edition", "marketPrice": 15.0},
                        {"productId": 1, "subTypeName": "Unlimited", "marketPrice": 3.25},
                        {"productId": 1, "subTypeName": "1st Edition Holofoil", "marketPrice": 60.0},
                    ]})
                if failed and "/24837/" in url:
                    raise OSError("provider unavailable")
                return json.dumps({"results": [
                    {"productId": 1, "subTypeName": "Normal",
                     "marketPrice": 15.0 if "/24722/" in url else 0}
                ]})
            self.fail(f"unexpected endpoint: {url}")

        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "en-prices.json"
            before = '{"stamp":"old","prices":{"me55-1":9}}'
            if early_printings:
                before = '{"schema":2,"stamp":"new","prices":{"me55-1":9},"variants":{}}'
            output.write_text(before)
            # Keep production guards intact; lower only the whole-feed size
            # floor for this two-card fixture.
            with patch.multiple(builder, OUT=output, fetch=fetch,
                                REQUIRED_SETS={"me55": 1, "me55c": 1},
                                MIN_PRICED_CARDS=2), patch.object(builder.time, "sleep"):
                result = builder.main()
            if failed or empty_map:
                self.assertEqual(result, 1)
                self.assertEqual(output.read_text(), before)
            else:
                self.assertEqual(result, 0)
                expected = {"normal": {"market": 15.0}}
                if early_printings:
                    expected = {"1stEditionNormal": {"market": 15.0}, "unlimitedNormal": {"market": 3.25},
                                "1stEditionHolofoil": {"market": 60.0}}
                self.assertEqual(json.loads(output.read_text()), {
                    "schema": 2, "variantRevision": builder.VARIANT_REVISION, "stamp": "new",
                    "prices": {"me55-1": 60.0 if early_printings else 15.0, "me55c-1": 0},
                    "variants": {"me55-1": expected,
                                 "me55c-1": {"normal": {"market": 0}}},
                })

    def test_exact_history_group_beats_reused_abbreviation(self):
        groups = [{"groupId": 1853, "abbreviation": "BST"},
                  {"groupId": 2765, "abbreviation": "BST"}]
        for order in [groups, groups[::-1]]:
            self.assertEqual(builder.resolve_set_owners(order, {"2765": "swsh5"}, {"BST": "swsh5"}),
                             {"2765": "swsh5"})
            self.assertEqual(builder.resolve_set_owners(order, {}, {"BST": "swsh5"}), {})

    def test_ambiguous_collector_numbers_are_not_guessed(self):
        def product(pid, name, number):
            return {"productId": pid, "name": name, "extendedData": [{"name": "Number", "value": number}]}
        products = [
            product(1, "Venusaur", "15/102"), product(2, "Here Comes Team Rocket!", "15/82"),
            product(3, "Thwackey - 115 (Prerelease) [Staff]", "115"),
            product(4, "Thwackey - 115", "115"),
            product(5, "Unown V (Full Art)", "177/195"),
        ]
        for order in [products, products[::-1]]:
            self.assertEqual(dict(builder.unique_products("set", order)), {"set-115": 4, "set-177": 5})

    def test_same_day_v2_rebuild_separates_bare_editions_from_holo(self):
        self.run_pull(early_printings=True)

    def test_static_pull_retains_both_30th_anniversary_sets(self):
        self.run_pull()

    def test_partial_outage_preserves_last_good_snapshot(self):
        self.run_pull(failed=True)

    def test_incomplete_mapping_preserves_last_good_snapshot(self):
        self.run_pull(empty_map=True)


if __name__ == "__main__":
    unittest.main()
