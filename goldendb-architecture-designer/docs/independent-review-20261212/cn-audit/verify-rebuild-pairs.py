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


def check_membership():
    report = read('shared-change')
    assert not any(report[k] for k in ('approved', 'canDeploy', 'evidenceVerified'))
    refs = report['evidenceChanges']
    assert refs['counts'] == {'新增引用': 1, '更换引用': 1, '取消引用': 1}
    assert len(refs['rows']) == 3
    groups = {g['evidenceRef']: g for g in refs['groups']}
    assert set(groups) == {'TEST-REF', 'TEST-REF-OTHER'}
    changes = {key(row): row for row in report['rows']}
    inputs = {}
    for side, name in [('previous', 'moved-instance'), ('current', 'mixed-instance')]:
        raw = (root / (name + '.json')).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == report[side + 'Sha256']
        inputs[side] = {key(r): (i, r) for i, r in enumerate(json.loads(raw)['rows'], 1)}
    for ref, group in groups.items():
        kept = {key(r) for r in group['retained']}
        assert len(kept) == len(group['retained'])
        for side, field in [('previous', 'departedRows'), ('current', 'joinedRows')]:
            data = inputs[side]
            expected = {k for k, (_, r) in data.items() if r['evidenceRef'] == ref}
            assert group[side + 'Count'] == len(expected)
            indices = group[field]
            assert indices == [i for i, r in enumerate(refs['rows'], 1) if r[side].get('evidenceRef') == ref]
            links = [refs['rows'][i - 1] for i in indices] + group['retained']
            assert len(links) == len(expected) and {key(r) for r in links} == expected
            hosts, components = set(), set()
            for link in links:
                kind, obj = key(link)
                info = link[side]
                assert info['recordRow'] == data[kind, obj][0] and info['evidenceRef'] == ref
                if kind == '主机':
                    host = obj
                else:
                    assert kind in ('组件', '构建', '监控')
                    host = data['组件', obj][1]['actual']['hostId']
                    components.add(obj)
                    change = changes[kind, obj]
                    assert link['deploymentChange'] == change['change']
                    assert link['changedFields'] == change['changedFields']
                assert info['reported']['hostIds'] == [host]
                assert info['reported']['componentIds'] == ([] if kind == '主机' else [obj])
                hosts.add(host)
            assert group[side + 'Scope'] == dict(hostIds=sorted(hosts), componentIds=sorted(components))
    split = read('split-change')['evidenceChanges']
    old = next(g for g in split['groups'] if g['evidenceRef'] == 'TEST-REF')
    assert old['departedRows'] == list(range(1, 15)) and not old['retained']
    assert old['currentScope'] == dict(hostIds=[], componentIds=[])
    assert len(split['rows']) == 14 and len(split['groups']) == 14
    group = groups['TEST-REF']
    return dict(retained=len(group['retained']), departed=len(group['departedRows']),
                joined=len(group['joinedRows']), withdrawn=len(old['departedRows']),
                hosts=[len(group[side + 'Scope']['hostIds']) for side in inputs])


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
    print(json.dumps(dict(scenarios=len(expected), linkedChanges=3, singleSideRefs=13, membership=check_membership())))


if __name__ == '__main__':
    verify()
