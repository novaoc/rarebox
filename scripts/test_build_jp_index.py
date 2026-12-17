import unittest

from build_jp_index import catalog_set, keep_verified_sgg, sgg_complete


def rows():
    return [
        ["sGG", f"{n:03d}", "Gengar VMAX" if n in {2, 20} else "Card",
         24.26 if n == 2 else 0, 593911 + n]
        for n in range(1, 21)
    ]


class JapaneseIndex(unittest.TestCase):
    def test_verified_fallback_never_opts_in_unknown_groups(self):
        self.assertEqual(catalog_set({"abbreviation": "sGG", "groupId": 23826}, {}),
                         ("sGG", "Gengar VMAX High-Class Deck", False))
        self.assertIsNone(catalog_set({"abbreviation": "sGG", "groupId": 42}, {}))
        self.assertIsNone(catalog_set({"abbreviation": "SGI", "groupId": 23827}, {}))
        self.assertEqual(catalog_set({"abbreviation": "sv8a"}, {"sv8a": "SV8a"}),
                         ("SV8a", None, True))

    def test_incomplete_refresh_retains_both_printings_without_relabeling_prices(self):
        complete = rows()
        self.assertTrue(sgg_complete(complete))
        self.assertFalse(sgg_complete(complete[:-1]))
        previous = {"stamp": "old", "cards": complete}
        sets = {}
        updated = keep_verified_sgg(complete[:-1], sets, previous, "new")
        self.assertTrue(sgg_complete(updated))
        self.assertEqual(updated[1][3:], [0, 593913])
        self.assertEqual(updated[-1][3:], [0, 593931])
        self.assertFalse(sets["sgg"]["scans"])
        self.assertEqual(previous["cards"][1][3], 24.26)


from copy import deepcopy
import json
from pathlib import Path
import tempfile
from unittest.mock import patch

import build_jp_index as builder


def cited_groups(manifest):
    groups = {g: [] for g in manifest["groups"].values()}
    for sid, lid, label, pid in manifest["rows"]:
        group = manifest["groups"][sid]
        groups[group].append({"groupId": group, "categoryId": 85, "productId": pid, "name": label,
                              "url": f"https://www.tcgplayer.com/product/{pid}/pokemon-japan-placeholder",
                              "extendedData": [{"name": "Number", "value": f"{lid}/{sid}"}]})
    return groups


class ReviewedJapanesePromos(unittest.TestCase):
    def setUp(self):
        self.manifest = builder.load_reviewed_promos()
        self.products = cited_groups(self.manifest)

    def test_only_reviewed_commercial_printings_get_exact_unpriced_catalog_rows(self):
        baseline = rows() + [["SV8a", "217", "Umbreon ex", 49, 602681]]
        products = deepcopy(self.products)
        products[24423].append({"groupId": 24423, "categoryId": 85, "productId": 714049,
                                "name": "Spritzee - 090/M-P",
                                "extendedData": [{"name": "Number", "value": "090/M-P"}]})
        result = builder.append_reviewed_promos(baseline, products, self.manifest)
        self.assertEqual(result[:len(baseline)], baseline)
        self.assertEqual(len(result) - len(baseline), 63)
        self.assertTrue(builder.reviewed_promo_index_complete(result, self.manifest))
        self.assertNotIn(714049, [r[4] for r in result])
        self.assertEqual(builder.append_reviewed_promos(result, products, self.manifest), result)

    def test_marketplace_locale_printing_conflicts_or_duplicate_rows_abort(self):
        for field, wrong in [
            ("categoryId", 3), ("groupId", 1), ("name", "Wrong printing"),
            ("extendedData", [{"name": "Number", "value": "999/M-P"}]),
        ]:
            products = deepcopy(self.products)
            products[24423][0][field] = wrong
            with self.assertRaises(ValueError):
                builder.append_reviewed_promos([], products, self.manifest)
        products = deepcopy(self.products)
        products[24423].append(products[24423][0])
        with self.assertRaises(ValueError):
            builder.append_reviewed_promos([], products, self.manifest)
        sid, n, label, pid = self.manifest["rows"][0]
        with self.assertRaises(ValueError):
            builder.append_reviewed_promos([[sid, n, label, 0, pid + 1]], self.products, self.manifest)

    def test_refresh_failure_keeps_the_exact_previous_artifact_without_restamping(self):
        manifest = self.manifest
        products = deepcopy(self.products)
        prior = {"stamp": "old", "cards": builder.append_reviewed_promos(rows(), products, manifest),
                 "sets": {"sgg": {"scans": False}}}
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "jp-index.json"
            save = json.dumps(prior, ensure_ascii=False).encode()
            output.write_bytes(save)
            def fake(url):
                if url.endswith("last-updated.txt"):
                    return "new"
                if url == builder.TCGDEX_SETS:
                    return json.dumps([{"id": "M-P"}, {"id": "SV-P"}])
                if url.endswith("/groups"):
                    return json.dumps({"results": [
                        {"abbreviation": sid, "groupId": gid, "name": sid}
                        for sid, gid in manifest["groups"].items()
                    ]})
                if url.endswith("/24423/products"):
                    raise TimeoutError("fictional upstream timeout")
                if url.endswith("/23779/products"):
                    return json.dumps({"results": products[23779]})
                if url.endswith("/prices"):
                    return json.dumps({"results": []})
                raise AssertionError(url)
            with patch.object(builder, "OUT", output), patch.object(builder, "fetch", fake), \
                 patch.object(builder, "pokellector_logos", lambda: {}), \
                 patch.object(builder, "tcgdex_has_scans", lambda _set: False), \
                 patch.object(builder.time, "sleep", lambda _wait: None):
                with self.assertRaisesRegex(ValueError, "24423 unavailable"):
                    builder.main()
            self.assertEqual(output.read_bytes(), save)



if __name__ == "__main__":
    unittest.main()
