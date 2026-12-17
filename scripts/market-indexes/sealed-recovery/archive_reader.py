"""Read 7-Zip archive members in memory via Linux libarchive (no extraction)."""
import ctypes as C
import ctypes.util
import re

LIB = ctypes.util.find_library('archive')
if not LIB:
    raise RuntimeError('System libarchive with 7zip support is required')
lib = C.CDLL(LIB)
Void = C.c_void_p
Pvoid = C.POINTER(Void)

def function(name, output, *args):
    f = getattr(lib, name)
    f.restype, f.argtypes = output, args
    return f

archive_new = function('archive_read_new', Void)
support_7zip = function('archive_read_support_format_7zip', C.c_int, Void)
archive_open = function('archive_read_open_filename', C.c_int, Void, C.c_char_p, C.c_size_t)
next_header = function('archive_read_next_header', C.c_int, Void, Pvoid)
archive_error_string = function('archive_error_string', C.c_char_p, Void)
entry_path = function('archive_entry_pathname', C.c_char_p, Void)
entry_size = function('archive_entry_size', C.c_int64, Void)
archive_data = function('archive_read_data', C.c_ssize_t, Void, Void, C.c_size_t)
skip_data = function('archive_read_data_skip', C.c_int, Void)
archive_free = function('archive_read_free', C.c_int, Void)

def read_archive(path, should_read):
    a = archive_new()
    if not a:
        raise RuntimeError('Cannot allocate archive reader')
    name = None
    def err():
        desc = (archive_error_string(a) or b'Unknown libarchive error').decode('utf-8', errors='replace')
        return RuntimeError(f'{path.name}:{name or ""} {desc}')
    try:
        if support_7zip(a) != 0 or archive_open(a, str(path).encode(), 131_072) != 0:
            raise err()
        entry = Void()
        while True:
            status = next_header(a, C.byref(entry))
            if status == 1:
                break
            if status != 0:
                raise err()
            name = entry_path(entry).decode('utf-8')
            if not should_read(name):
                if skip_data(a) != 0:
                    raise err()
                continue
            size = entry_size(entry)
            if size < 0 or size > 64 * 1024 * 1024:
                raise ValueError(f'Unexpected uncompressed size: {path.name}:{name}')
            data = C.create_string_buffer(size)
            count = 0
            while count < size:
                read = archive_data(a, C.byref(data, count), size - count)
                if read <= 0:
                    raise err()
                count += read
            # Read through the end so libarchive checks the member CRC.
            check = C.create_string_buffer(1)
            if archive_data(a, check, 1) != 0:
                raise err()
            yield name, data.raw
    finally:
        archive_free(a)

if __name__ == '__main__':
    import collections
    import json
    from pathlib import Path
    import sys
    a = Path(sys.argv[1])
    counts = collections.Counter()
    prefixes = set()
    for n, data in read_archive(a, lambda x: x.endswith('/prices')):
        stem = n.strip('/').split('/')
        prefixes.add(stem[0])
        counts[stem[1]] += 1
        if stem[1] in {'3','85','89'}:
            doc=json.loads(data)
            if any(str(r.get('productId')) in {'503313','565243','658675'} for r in doc['results']):
                print(n, [r for r in doc['results'] if str(r.get('productId')) in {'503313','565243','658675'}], flush=True)
    print(sorted(prefixes), sorted(counts.items()))
