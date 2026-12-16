"""Offline regression checks for RiftCodex indexing."""
import unittest
from unittest.mock import patch

import build_name_index as index


def card(number):
    return {"id": f"ogn-{number}", "set": {"set_id": "OGN"}, "collector_number": number,
            "name": "Ahri (Signature)" if number == 51 else f"Card {number}"}


def batch(rows, page, total, pages=2):
    return {"page": page, "pages": pages, "total": total, "items": rows}


class RiftboundIndexTest(unittest.TestCase):
    def setUp(self):
        self.sets = batch([{"id": "origins", "set_id": "OGN"}], 1, 1, 1)
        self.first = batch([card(i) for i in range(1, 51)], 1, 51)

    def read(self, *responses):
        with patch.object(index, "fetch", side_effect=[self.sets, self.first, *responses]) as fetch, \
                patch.object(index.time, "sleep"):
            result = index.riftbound_names()
            self.assertEqual(fetch.call_args.args[0], "https://api.riftcodex.com/cards?set_id=OGN&page=2")
            return result

    def test_provider_caps_pages_at_fifty(self):
        rows = self.read(batch([card(51)], 2, 51))
        self.assertEqual(len(rows), 51)
        self.assertEqual(rows[-1], ["riftbound", "OGN", "51", "Ahri (Signature)"])

    def test_bad_pagination_never_returns_a_partial_index(self):
        for last in (self.first, batch([], 2, 51), batch([card(50)], 2, 51),
                     batch([card(51)], 2, 52), batch([card(51)], 2, 51, 3)):
            with self.subTest(page=last["page"], items=len(last["items"])):
                with self.assertRaises(ValueError):
                    self.read(last)

    def test_short_last_page_rejected(self):
        self.first["total"] = 52
        with self.assertRaisesRegex(ValueError, "51/52"):
            self.read(batch([card(51)], 2, 52))

    def test_reject_wrong_set(self):
        wrong = dict(card(51), set={"set_id": "PR"})
        with self.assertRaisesRegex(ValueError, "invalid RiftCodex card"):
            self.read(batch([wrong], 2, 51))


if __name__ == "__main__":
    unittest.main()
