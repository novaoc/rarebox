"""GET /api/pricecharting_grades?id=PRICECHARTING_ID.

PriceCharting's CORS-open search JSON exposes only loose, PSA 10, and Grade 9.
The public product page contains the complete grade guide. This same-origin,
read-only proxy resolves a numeric product ID and returns a normalized map.
"""

from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler
import json
import re
import urllib.parse
import urllib.request

PC_HOST = "www.pricecharting.com"
PC_PATH = re.compile(r"/game/[a-z0-9_.&!'+()-]{1,160}/[a-z0-9_.&!'+()-]{1,200}", re.I)


def valid_product_path(path):
    return bool(PC_PATH.fullmatch(path)) and not any(p in (".", "..") for p in path.split("/"))


def canonical_product_path(url):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "https" or parts.netloc != PC_HOST or parts.query or parts.fragment:
        return None
    path = urllib.parse.unquote(parts.path)
    return path if valid_product_path(path) else None


class ProductRedirect(urllib.request.HTTPRedirectHandler):
    def __init__(self, pinned_path):
        self.pinned_path = pinned_path

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        path = canonical_product_path(newurl)
        if not path or (self.pinned_path and path != self.pinned_path):
            raise ValueError("unexpected_redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

MAX_HTML = 2_000_000
LABEL_KEYS = {
    "Ungraded": "ungraded",
    **{f"Grade {n}": f"grade{n}" for n in range(1, 10)},
    "Grade 9.5": "grade9_5",
    "TAG 10": "tag10",
    "ACE 10": "ace10",
    "SGC 10": "sgc10",
    "CGC 10": "cgc10",
    "PSA 10": "psa10",
    "BGS 10": "bgs10",
    "BGS 10 Black": "bgs10_black",
    "CGC 10 Pristine": "cgc10_pristine",
}


def parse_money(text):
    value = re.sub(r"[^0-9.]", "", text or "")
    if not value:
        return None
    try:
        number = float(value)
        return number if number >= 0 else None
    except ValueError:
        return None


class GradeTableParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_cell = False
        self.full_depth = 0
        self.cell_parts = []
        self.row = []
        self.prices = {}

    def handle_starttag(self, tag, attrs):
        attr_map = dict(attrs)
        if tag == "div" and (self.full_depth or attr_map.get("id") == "full-prices"):
            self.full_depth += 1
        if self.full_depth and tag in ("td", "th"):
            self.in_cell = True
            self.cell_parts = []

    def handle_data(self, data):
        if self.in_cell:
            self.cell_parts.append(data)

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.in_cell:
            self.row.append(" ".join("".join(self.cell_parts).split()))
            self.in_cell = False
        elif tag == "tr":
            if len(self.row) >= 2 and self.row[0] in LABEL_KEYS:
                value = parse_money(self.row[1])
                if value is not None:
                    self.prices[LABEL_KEYS[self.row[0]]] = value
            self.row = []
        elif tag == "div" and self.full_depth:
            self.full_depth -= 1


def parse_grade_prices(html):
    parser = GradeTableParser()
    parser.feed(html)
    return parser.prices


class handler(BaseHTTPRequestHandler):
    def _json(self, status, payload):
        body = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=21600")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        try:
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query, max_num_fields=8)
        except ValueError:
            self._json(400, {"error": "invalid_product"})
            return
        raw_id = query.get("id", [""])[0]
        path = query.get("path", [""])[0]
        if not ((path and not raw_id and valid_product_path(path))
                or (not path and re.fullmatch(r"[0-9]{1,20}", raw_id))):
            self._json(400, {"error": "invalid_product"})
            return
        lookup = path or f"/game/{raw_id}"
        url = f"https://{PC_HOST}{urllib.parse.quote(lookup, safe='/&')}"
        req = urllib.request.Request(url, headers={
            "User-Agent": "Rarebox/1.4 (+https://rarebox.io)",
            "Accept": "text/html",
        })
        try:
            opener = urllib.request.build_opener(ProductRedirect(path))
            with opener.open(req, timeout=12) as response:
                final_path = canonical_product_path(response.geturl())
                if not final_path or (path and final_path != path):
                    raise ValueError("unexpected_product")
                body = response.read(MAX_HTML + 1)
                if len(body) > MAX_HTML:
                    raise ValueError("response_too_large")
                prices = parse_grade_prices(body.decode("utf-8", "replace"))
                if not prices:
                    self._json(404, {"error": "no_grade_data"})
                    return
                self._json(200, {"id": raw_id or None, "product_url": response.geturl(), "prices": prices})
        except Exception:
            self._json(502, {"error": "upstream_unavailable"})
