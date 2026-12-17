#!/usr/bin/env python3
"""Cache TCGCSV immutable daily archives once; no browser/client requests."""
import argparse
import concurrent.futures
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import threading
import shutil
import time
import urllib.error
import urllib.request

URL = 'https://tcgcsv.com/archive/tcgplayer/prices-{}.ppmd.7z'
MAGIC = bytes.fromhex('377abcaf271c')
HEADERS = {'User-Agent': 'Rarebox/1.6 (+https://rarebox.io)'}
STOP = threading.Event()
LOCK = threading.Lock()
LAST_REQUEST = 0.0
INTERVAL = 1.0
MIN_FREE = 2*1024**3

def digest_bytes(data):
    if not data.startswith(MAGIC) or not 300_000 < len(data) < 12*1024*1024:
        raise ValueError('Unexpected archive magic or size')
    return sha256(data).hexdigest()

def fetch(day, cache, expected_hash):
    global LAST_REQUEST
    destination = cache / f'{day}.7z'
    if destination.exists():
        data = destination.read_bytes()
        digest = digest_bytes(data)
        if expected_hash and digest != expected_hash:
            raise ValueError(f'{day}: immutable checksum mismatch in cached file, no automatic re-download')
        return day, 'cached', len(data), digest
    if shutil.disk_usage(cache).free < MIN_FREE:
        STOP.set()
        return day, 'low server storage; paused', 0, None
    failure = None
    for attempt in range(3):
        if STOP.is_set():
            return day, 'stopped', 0, None
        try:
            with LOCK:
                if STOP.is_set():
                    return day, 'stopped', 0, None
                delay = LAST_REQUEST + INTERVAL - time.monotonic()
                if delay > 0:
                    time.sleep(delay)
                LAST_REQUEST = time.monotonic()
            with urllib.request.urlopen(urllib.request.Request(URL.format(day), headers=HEADERS), timeout=35) as resp:
                data = resp.read(12*1024*1024)
                if (len_header := resp.headers.get('Content-Length')) and len(data)!=int(len_header):
                    raise ValueError('Truncated archive')
            digest = digest_bytes(data)
            if expected_hash and digest != expected_hash:
                raise ValueError(f'{day}: archive no longer matches recorded immutable checksum')
            temp = destination.with_suffix('.part')
            temp.write_bytes(data)
            temp.replace(destination)
            return day, 'verified', len(data), digest
        except urllib.error.HTTPError as e:
            if e.code in (403, 429):
                STOP.set()
                return day, f'provider declined ({e.code})', 0, None
            if e.code == 404:
                return day, 'not published (404)', 0, None
            failure = e
        except Exception as e:
            failure = e
        if attempt < 2:
            time.sleep([5, 15][attempt])
    return day, f'failed after capped retries: {failure}', 0, None

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--start', type=date.fromisoformat, required=True)
    p.add_argument('--end', type=date.fromisoformat, required=True)
    p.add_argument('--cache', type=Path, required=True)
    p.add_argument('--verify-manifest', type=Path)
    p.add_argument('--workers', type=int, choices=(1,2), default=2)
    p.add_argument('--priority-weekly', action='store_true', help='Verify Mondays and calendar edges first, then all other days.')
    p.add_argument('--ledger', type=Path, help='Append date-specific success/failure records so work can resume.')
    p.add_argument('--progress', type=Path, help='Update this JSON file after each completed day.')
    p.add_argument('--hold', type=Path, help='Stop new upstream transfers if this sentinel file appears.')
    a = p.parse_args()
    if a.end < a.start:
        p.error('end is before start')
    checksums = {} if not a.verify_manifest else {d: meta.get('sha256') for d, meta in json.loads(a.verify_manifest.read_text())['days'].items()}
    a.cache.mkdir(parents=True, exist_ok=True)
    days = [a.start + timedelta(days=i) for i in range((a.end-a.start).days+1)]
    if a.priority_weekly:
        days.sort(key=lambda d: (d not in (a.start,a.end) and d.weekday() != 0, d))
    def perform(day):
        if a.hold and a.hold.exists():
            STOP.set()
        return fetch(day, a.cache, checksums.get(day.isoformat()))
    failed = []
    completed = cached = transferred = bytes_total = 0
    started = time.time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=a.workers) as pool:
        for day, status, size, digest in pool.map(perform, days):
            print(day, status, size, digest, flush=True)
            row = {'date': day.isoformat(), 'status': status, 'bytes': size, 'sha256': digest, 'url': URL.format(day)}
            if a.ledger:
                with a.ledger.open('a',encoding='utf-8') as log:
                    log.write(json.dumps(row)+'\n')
            completed += 1
            if digest:
                bytes_total += size
                if status == 'cached': cached += 1
                else: transferred += 1
            else:
                failed.append(day.isoformat())
            if a.progress:
                part = a.progress.with_suffix('.tmp')
                part.write_text(json.dumps({'first': a.start.isoformat(), 'last': a.end.isoformat(),
                    'expected': len(days), 'processed': completed, 'cached': cached, 'transferred': transferred,
                    'remaining': len(days) - completed, 'validatedBytes': bytes_total,
                    'failedDates': failed, 'lastResult': row, 'archiveCache': str(a.cache),
                    'secondsElapsed': round(time.time()-started), 'paused': STOP.is_set()},indent=2)+'\n')
                part.replace(a.progress)
    if failed:
        p.exit(1, 'Missing verified source archives: ' + ', '.join(failed) + '\n')
