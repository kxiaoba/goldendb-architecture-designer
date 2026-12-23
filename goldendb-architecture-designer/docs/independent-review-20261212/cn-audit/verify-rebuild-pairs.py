"""Cross-check exported T15 comparisons against the input records and change report."""
import hashlib
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])


def read(name):
    return json.loads((root / (name + '.json')).read_text(encoding='utf-8'))


def key(row):
    return row['kind'], row['id']


def verify():
    expected = {
        'same-file': (False, 0, 0, 0), 'reused': (True, 1, 0, 0),
        'swapped': (True, 2, 0, 0), 'extra': (True, 0, 0, 1),
        'missing-entry': (True, 0, 0, 1), 'one-sided': (True, 0, 0, 1),
        'no-common': (True, 0, 1, 13)
    }
    for label, (blocked, warnings, old, new) in expected.items():
        report = read('pair-' + label)
        assert not any(report[k] for k in ('approved', 'canDeploy', 'evidenceVerified'))
        assert report['materialsBlocked'] is blocked, label
        assert report['batchWarningCount'] == int(warnings > 0)
        assert sum(len(row['batchWarnings']) for row in report['rows']) == warnings
        assert report['reviewCount'] == len(report['rows']) == int(label != 'no-common')
        assert len(report['unpaired']['previous']) == old
        assert len(report['unpaired']['current']) == new
    report = read('pair-no-common')
    assert {r['evidenceRef'] for r in report['unpaired']['current']} == {
        'SPLIT-' + str(i) for i in range(1, 14)}
    pair, changes = read('pair-same-file'), read('initialChange')
    entry = pair['rows'][0]
    assert entry['status'] == '内容相同' and entry['needsReview']
    refs = []
    for side, name in [('previous', 'moved-instance'), ('current', 'corrected-instance')]:
        data = (root / (name + '.json')).read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        assert pair[side]['recordSha256'] == changes[side + 'Sha256'] == digest
        refs.append({key(row): i for i, row in enumerate(json.loads(data)['rows'], 1)
                     if row['evidenceRef'] == entry['evidenceRef']})
    old, new = refs
    delta = {key(r): r for r in changes['rows'] if key(r) in old and key(r) in new}
    assert len(entry['objectChanges']) == len(delta) == 3
    for row in entry['objectChanges']:
        obj = key(row)
        assert (row['previousRow'], row['currentRow']) == (old[obj], new[obj])
        source = delta.pop(obj)
        assert all(row[k] == source[k] for k in ('change', 'changedFields'))
    assert not delta
    print(json.dumps(dict(scenarios=len(expected), linkedChanges=3, singleSideRefs=13)))


if __name__ == '__main__':
    verify()
