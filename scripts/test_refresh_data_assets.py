"""Exercise app publication against a file:// remote only, without scraping."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
BUILDERS = {
    "riftbound_prices": "public/riftbound-prices.json",
    "jp_prices": "public/jp-prices.json",
    "en_prices": "public/en-prices.json",
    "en_extras": "public/en-extras.json",
    "jp_index": "public/jp-index.json",
    "op_prices": "public/op-prices.json",
    "ygo_prices": "public/ygo-prices.json",
    "name_index": "public/name-index.json",
    "riftbound_printings": "public/riftbound-printings.json",
    "sealed_index": "public/sealed-index/fixture.json",
    "meta_decks": "public/meta-decks/fixture.json",
}

BUILDER = '''
from pathlib import Path
import os
import subprocess
import sys

if CURRENT == "name_index" and os.environ.get("CONTEND"):
    contender = Path(os.environ["CONTEND"])
    sentinel = contender.parent / "contended"
    if not sentinel.exists():
        sentinel.touch()
        (contender / "public/name-index.json").write_text("concurrent asset change")
        (contender / "source.txt").write_text("new source")
        for args in [("add", "."), ("commit", "-m", "concurrent refresh"), ("push", "origin", "main")]:
            subprocess.run(["git", *args], cwd=contender, check=True)
Path(OUTPUT).write_text(Path("source.txt").read_text())
if os.environ.get("FAIL") == CURRENT:
    if CURRENT == "meta_decks":
        Path("public/meta-decks/partial.json").write_text("{}")
    sys.exit(1)  # a failed builder may have left a partial tracked output
'''


class Publication(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.temp = Path(directory.name)
        self.cat = self.temp / "remote.git"
        self.work = self.temp / "worker"
        self.other = self.temp / "other"
        self.git(self.temp, "init", "--bare", "--initial-branch=main", str(self.cat))
        self.work.mkdir()
        self.git(self.work, "init", "--initial-branch=main")
        self.config(self.work)
        (self.work / "scripts/data").mkdir(parents=True)
        for name, output in BUILDERS.items():
            p = self.work / output
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("last good")
            (self.work / f"scripts/build_{name}.py").write_text(
                f"CURRENT = {name!r}\nOUTPUT = {output!r}\n" + BUILDER
            )
        (self.work / "scripts/data/ygo_products.json").write_text("{}")
        (self.work / "source.txt").write_text("first pass")
        shutil.copy(HERE / "refresh_data_assets.sh", self.work / "scripts")
        self.git(self.work, "add", ".")
        self.git(self.work, "commit", "-m", "initial")
        self.git(self.work, "remote", "add", "origin", self.cat.as_uri())
        self.git(self.work, "push", "-u", "origin", "main")
        self.git(self.temp, "clone", self.cat.as_uri(), str(self.other))
        self.config(self.other)

    def git(self, cwd, *cmd):
        p = subprocess.run(["git", *cmd], cwd=cwd, capture_output=True, text=True, check=True)
        return p.stdout.strip()

    def config(self, path):
        self.git(path, "config", "user.name", "Test fixture")
        self.git(path, "config", "user.email", "test@example.invalid")

    def refresh(self, **env):
        return subprocess.run(["bash", "scripts/refresh_data_assets.sh"], cwd=self.work,
                              env={**os.environ, "RUNNER_TEMP": str(self.temp), **env},
                              text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=35)

    def read(self, path):
        return self.git(self.cat, "show", f"main:{path}")

    def test_concurrent_publication_rebuilds_from_latest_main(self):
        p = self.refresh(CONTEND=str(self.other))
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertIn("Refresh attempt 2", p.stdout)
        self.assertIn("discarding generated files", p.stdout)
        self.assertEqual(self.read("public/name-index.json"), "new source")
        self.assertEqual(self.read("public/en-prices.json"), "new source")
        self.assertEqual(self.read("public/riftbound-printings.json"), "new source")
        self.assertEqual(self.git(self.cat, "show", "-s", "--format=%s", "main^"), "concurrent refresh")
        self.assertEqual(self.git(self.work, "status", "--short"), "")

    def test_english_failure_keeps_previous_quote_and_reports_failure(self):
        p = self.refresh(FAIL="en_prices")
        self.assertEqual(p.returncode, 1, p.stdout)
        self.assertIn("English Pokémon prices did not refresh", p.stdout)
        self.assertEqual(self.read("public/en-prices.json"), "last good")
        self.assertEqual(self.read("public/ygo-prices.json"), "first pass")

    def test_optional_failure_cannot_publish_new_partial_file(self):
        p = self.refresh(FAIL="meta_decks")
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertIn("build_meta_decks did not refresh", p.stdout)
        self.assertEqual(self.read("public/meta-decks/fixture.json"), "last good")
        with self.assertRaises(subprocess.CalledProcessError):
            self.read("public/meta-decks/partial.json")
        self.assertEqual(self.read("public/en-prices.json"), "first pass")

    def test_optional_riftbound_identity_refresh_keeps_last_good_snapshot(self):
        p = self.refresh(FAIL="riftbound_printings")
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertIn("build_riftbound_printings did not refresh", p.stdout)
        self.assertEqual(self.read("public/riftbound-printings.json"), "last good")

    def test_optional_jp_index_refresh_rolls_back_partial_asset_and_publishes_other_feeds(self):
        p = self.refresh(FAIL="jp_index")
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertIn("build_jp_index did not refresh", p.stdout)
        self.assertEqual(self.read("public/jp-index.json"), "last good")
        self.assertEqual(self.read("public/jp-prices.json"), "first pass")
        self.assertEqual(self.read("public/ygo-prices.json"), "first pass")
        self.assertEqual(self.read("public/name-index.json"), "first pass")
        self.assertEqual(self.read("public/sealed-index/fixture.json"), "first pass")

    def test_required_failure_leaves_main_unchanged(self):
        p = self.refresh(FAIL="op_prices")
        self.assertNotEqual(p.returncode, 0, p.stdout)
        self.assertEqual(self.git(self.cat, "show", "-s", "--format=%s", "main"), "initial")
        self.assertEqual(self.read("public/op-prices.json"), "last good")

    def test_noop_does_not_push_new_commit(self):
        self.assertEqual(self.refresh().returncode, 0)
        before = self.git(self.cat, "rev-parse", "main")
        p = self.refresh()
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertIn("No data changes", p.stdout)
        self.assertEqual(self.git(self.cat, "rev-parse", "main"), before)


if __name__ == "__main__":
    unittest.main()
