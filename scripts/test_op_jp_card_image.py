#!/usr/bin/env python3
"""Regression tests for the Japanese One Piece card image proxy."""

import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest import mock
from urllib.parse import parse_qs, urlsplit


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "op_jp_card_image", ROOT / "api" / "op-jp-card-image.py"
)
proxy = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(proxy)


def make_handler(filename):
    request_handler = proxy.handler.__new__(proxy.handler)
    request_handler.path = f"/api/op-jp-card-image?file={filename}"
    request_handler.send_error = mock.Mock()
    request_handler.send_response = mock.Mock()
    request_handler.send_header = mock.Mock()
    request_handler.end_headers = mock.Mock()
    request_handler.wfile = io.BytesIO()
    return request_handler


class OpJpCardImageTests(unittest.TestCase):
    def test_every_catalogue_image_passes_the_allowlist(self):
        index = json.loads((ROOT / "public" / "op-jp-index.json").read_text())
        cards = [card for rows in index["cards"].values() for card in rows]
        self.assertGreater(len(cards), 0)
        failures = []
        for card in cards:
            image = urlsplit(card["image"])
            filenames = parse_qs(image.query, keep_blank_values=True).get("file", [])
            if image.path != "/api/op-jp-card-image" or len(filenames) != 1:
                failures.append((card["id"], card["image"], "unexpected proxy URL"))
            elif not proxy.ALLOWED_FILENAME.fullmatch(filenames[0]):
                failures.append((card["id"], filenames[0], "rejected filename"))
        self.assertFalse(failures, f"{len(failures)} of {len(cards)} catalogue images failed")

    def test_reprint_images_use_the_official_host(self):
        for filename in ("EB01-009_r1.png", "OP05-119_r2.png", "ST15-001_r3.png"):
            with self.subTest(filename=filename):
                response = mock.MagicMock()
                response.status = 200
                response.read.return_value = b"png"
                response.__enter__.return_value = response
                request_handler = make_handler(filename)
                with mock.patch.object(
                    proxy.urllib.request, "urlopen", return_value=response
                ) as urlopen:
                    request_handler.do_GET()
                request_handler.send_error.assert_not_called()
                request_handler.send_response.assert_called_once_with(200)
                self.assertEqual(b"png", request_handler.wfile.getvalue())
                request = urlopen.call_args.args[0]
                self.assertEqual(proxy.OFFICIAL_BASE + filename, request.full_url)
                self.assertEqual(8, urlopen.call_args.kwargs["timeout"])

    def test_unsafe_filenames_do_not_fetch_upstream(self):
        filenames = (
            "",
            "../OP05-119.png",
            "https://evil.example/OP05-119.png",
            "OP05-119_r1.jpg",
            "OP05-119_r1.png/extra",
            "OP05-119_r1.png?next=https://evil.example",
        )
        for filename in filenames:
            with self.subTest(filename=filename):
                request_handler = make_handler(filename)
                with mock.patch.object(proxy.urllib.request, "urlopen") as urlopen:
                    request_handler.do_GET()
                request_handler.send_error.assert_called_once_with(400, "Invalid filename")
                urlopen.assert_not_called()


if __name__ == "__main__":
    unittest.main()
