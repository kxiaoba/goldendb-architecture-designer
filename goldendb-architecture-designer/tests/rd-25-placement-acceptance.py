"""Reproduce the A fixture's exclusion proof and a clearly separate spare-host what-if."""
import argparse
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import runpy
import sys

import ortools
from ortools.sat.python import cp_model

ROOT = Path(__file__).resolve().parents[1]
RULE = ROOT / "tools/placement-oracle.py"
FIXTURE = ROOT / "examples/expansion-baseline-60-synthetic.json"
ENTRY = ROOT / "tests/rd-20-placement-oracle.py"
PASS = {"OPTIMAL", "FEASIBLE"}

def dump(root, name, value):
    data = (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + "\n").encode()
    with (root / name).open("xb") as out:
        out.write(data)
    return sha256(data).hexdigest()


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("new_output", type=Path)
    args = parser.parse_args()
    fixture = runpy.run_path(str(ENTRY))
    original = deepcopy(fixture["manifest"])
    policy = deepcopy(fixture["policy"])
    oracle = fixture["oracle"]
    # The previous fixture has been normalized by prepare() in its own test.
    for case in policy["cases"]:
        for key in ("_choices", "_resources", "_coverageViolation"):
            case.pop(key, None)
    # Known independent solver polarity, not a real database test.
    x = cp_model.CpModel()
    v = x.NewBoolVar("x")
    x.Add(v == 1)
    s = cp_model.CpSolver()
    assert s.StatusName(s.Solve(x)) in PASS
    x.Add(v == 0)
    assert s.StatusName(s.Solve(x)) == "INFEASIBLE"

    results = oracle.run(deepcopy(original), deepcopy(policy), 2, cp_model)
    assert all(x["status"] in PASS for x in results if x["kind"] in ("normal", "takeover"))
    rebuild = [x for x in results if x["kind"] == "same-center-rebuild"]
    assert len(rebuild) == 42 and all(x["status"] == "INFEASIBLE" and x["lostSlots"] == 4 for x in rebuild)

    actual_hosts = {x["id"]: x for x in original["assets"]}
    cap = {x["id"]: x for x in policy["assets"]}
    constraints = {x["id"]: x for x in policy["components"]}
    bounds = {}
    for zone in ("LOCAL", "METRO"):
        dn = [x for x in original["components"] if x["type"] == "DN" and x["zone"] == zone]
        eligible = set().union(*(set(constraints[x["id"]]["eligibleHosts"]) for x in dn))
        assert all(actual_hosts[x]["zone"] == zone for x in eligible)
        assert len(dn) == 84 and len(eligible) == 21 and all(cap[h]["maxDn"] == 4 for h in eligible)
        max_after_one = sum(cap[h]["maxDn"] for h in eligible) - max(cap[h]["maxDn"] for h in eligible)
        assert max_after_one == 80
        bounds[zone] = {"dnInstances": len(dn), "eligibleHosts": len(eligible), "slotsSurvivingOneFailureAtMost": max_after_one,
                        "minimumShortageUnderAnyInitialLayout": len(dn) - max_after_one,
                        "proof": "All 84 DN instances must remain in 21 same-center eligible hosts; each host permits at most four DN."}

    # Positive control: one empty eligible four-slot DN host per center. No project defaults change.
    spare_manifest, spare_policy = deepcopy(original), deepcopy(policy)
    distinct_reference = sha256((digest(FIXTURE) + ":temporary-spare-per-zone").encode()).hexdigest()
    spare_manifest["freezeSha256"] = spare_policy["freezeSha256"] = distinct_reference
    spare_policy["ruleSource"] = "SYNTHETIC CONTROL ONLY: one empty eligible four-slot DN host per center"
    for zone in bounds:
        h = "SYNTHETIC-DN-SPARE-" + zone
        spare_manifest["assets"].append({"id": h, "zone": zone})
        spare_policy["assets"].append({"id": h, "usable": dict.fromkeys(oracle.UNITS, 4), "maxComponents": 4, "maxDn": 4,
                                      "maxPerTenantDn": 4, "sharedDn": True})
        for c in spare_manifest["components"]:
            if c["type"] == "DN" and c["zone"] == zone:
                next(x for x in spare_policy["components"] if x["id"] == c["id"])["eligibleHosts"].append(h)
        for case in spare_policy["cases"]:
            if case["kind"] == "takeover" and case["id"] == zone:
                case["unavailableHosts"].append(h)
            else:
                case["reservedByHost"][h] = dict.fromkeys(oracle.UNITS, 0)
                case["sharedLinks"][0]["hosts"].append(h)
    spare_results = oracle.run(deepcopy(spare_manifest), deepcopy(spare_policy), 2, cp_model)
    assert len(spare_results) == 45 and all(x["status"] in PASS for x in spare_results)
    _, items, capacity, cases, placement = oracle.prepare(deepcopy(spare_manifest), deepcopy(spare_policy))
    for row in spare_results:
        assert oracle.verify(cases[row["caseId"]], row["placements"], items, capacity) is None
        if row["kind"] == "same-center-rebuild":
            moved = [i for i, h in row["placements"].items() if h != placement[i]]
            assert len(moved) == 4 and all(row["placements"][i] == "SYNTHETIC-DN-SPARE-" + items[i]["zone"] for i in moved)

    args.new_output.mkdir(mode=0o700)
    inputs = {name: dump(args.new_output, name, val) for name, val in {
        "original-manifest.json": original, "original-policy.json": policy,
        "spare-control-manifest.json": spare_manifest, "spare-control-policy.json": spare_policy}.items()}
    summary = {"schema": "goldendb-placement-acceptance-synthetic-v1", "solverVersion": ortools.__version__,
               "pythonVersion": sys.version.split()[0], "solverWorkers": 1, "secondsPerCase": 2,
               "fixtureSha256": digest(FIXTURE), "modelSourceSha256": digest(RULE), "runnerSha256": digest(Path(__file__)),
               "inputsSha256": inputs, "statuses": {"original": dict(Counter(x["status"] for x in results)),
               "spareControl": dict(Counter(x["status"] for x in spare_results))}, "bound": bounds, "canDeploy": False}
    dump(args.new_output, "original-results.json", results)
    dump(args.new_output, "spare-control-results.json", spare_results)
    dump(args.new_output, "summary.json", summary)
    print(json.dumps(summary["statuses"], sort_keys=True))

if __name__ == "__main__":
    main()
