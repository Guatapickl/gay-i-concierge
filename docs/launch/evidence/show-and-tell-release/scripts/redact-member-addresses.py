"""Copy the live check's JSON with every web address that is not one of the check's own test
addresses replaced by a placeholder.

The stream asks the preview service about the link in each post it shows, so the raw request log of
verify-live-release.mjs also holds the address a member put in an existing post. That address is
member content and stays out of the repository: the raw file is kept in the private work folder,
and this copy keeps everything else (statuses, times, pages, counts) unchanged.

Usage: python3 -I redact-member-addresses.py <raw live-check.json> <redacted output>
"""
import json
import sys

TEST_ADDRESSES = {
    'https://github.com/firebase/firebase-js-sdk',
    'https://www.rfc-editor.org/rfc/rfc9110.txt',
    'https://firebase.google.com/docs/storage/security',
}
PLACEHOLDER = '[address in an existing member post]'


def main() -> None:
    source, target = sys.argv[1], sys.argv[2]
    with open(source, encoding='utf-8') as handle:
        data = json.load(handle)
    replaced = 0

    def clean(value):
        nonlocal replaced
        if isinstance(value, dict):
            out = {}
            for key, item in value.items():
                if key == 'address' and isinstance(item, str) and item not in TEST_ADDRESSES:
                    replaced += 1
                    out[key] = PLACEHOLDER
                else:
                    out[key] = clean(item)
            return out
        if isinstance(value, list):
            return [clean(item) for item in value]
        if isinstance(value, str) and value.startswith('http') and '://' in value:
            # Any other address outside an 'address' field must be a test address or the site itself.
            if value not in TEST_ADDRESSES and not value.startswith('https://gayiclub.com'):
                raise SystemExit(f'unexpected address outside an address field: {value[:40]}...')
        return value

    redacted = clean(data)
    redacted['redaction'] = {
        'replaced_addresses': replaced,
        'placeholder': PLACEHOLDER,
        'note': 'Addresses other than the three test addresses were replaced after the run; see the script header.',
    }
    with open(target, 'x', encoding='utf-8') as handle:  # never overwrites
        handle.write(json.dumps(redacted, indent=2, ensure_ascii=False) + '\n')
    print(f'replaced {replaced} addresses; wrote {target}')


if __name__ == '__main__':
    main()
