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


if __name__ == "__main__":
    unittest.main()
