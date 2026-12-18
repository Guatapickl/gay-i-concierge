#!/usr/bin/env python3
"""Compare two unpacked source trees file by file (SHA-256 of bytes).

Usage: compare-trees.py <old tree> <new tree> <out json>
Prints and saves: files only in old (removed), only in new (added), changed,
and the count unchanged. File contents are not printed.
"""
import hashlib
import json
import os
import sys


def digests(root):
    out = {}
    for base, _dirs, files in os.walk(root):
        for name in files:
            full = os.path.join(base, name)
            rel = os.path.relpath(full, root)
            with open(full, 'rb') as fh:
                out[rel] = hashlib.sha256(fh.read()).hexdigest()
    return out


def main():
    if len(sys.argv) != 4:
        print(__doc__)
        return 2
    old_root, new_root, out_path = sys.argv[1:]
    if os.path.exists(out_path):
        print(f'refusing to overwrite {out_path}')
        return 2
    old, new = digests(old_root), digests(new_root)
    removed = sorted(set(old) - set(new))
    added = sorted(set(new) - set(old))
    changed = sorted(p for p in set(old) & set(new) if old[p] != new[p])
    unchanged = sorted(p for p in set(old) & set(new) if old[p] == new[p])
    result = {
        'old_root': old_root, 'new_root': new_root,
        'old_files': len(old), 'new_files': len(new),
        'removed': removed, 'added': added, 'changed': changed,
        'unchanged_count': len(unchanged),
    }
    with open(out_path, 'x', encoding='utf-8') as fh:
        json.dump(result, fh, indent=2)
        fh.write('\n')
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
