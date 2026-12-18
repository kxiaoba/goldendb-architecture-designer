"""Validate the independent 60-host constraint formulation, with CP-SAT when installed."""
import importlib.util
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("oracle", root / "tools/placement-oracle.py")
oracle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(oracle)
raw = json.loads((root / "examples/expansion-baseline-60-synthetic.json").read_text())
hosts = {h["id"]: h for h in raw["hosts"]}
instances = raw["instances"]
components = [{"id": c["id"], "type": {"OPS_CN": "CN", "MGMT": "MGR"}.get(c["component"], c["component"]),
               "tenantId": c["tenantId"], "group": c["groupId"] or (c["tenantId"] or "OPS")+"-CN", "hostId": c["hostId"], "zone": hosts[c["hostId"]]["siteId"]} for c in instances]
assets = [{"id": h["id"], "zone": h["siteId"]} for h in hosts.values()]
vector = dict.fromkeys(oracle.UNITS, 1)
zero = dict.fromkeys(oracle.UNITS, 0)
ref = "f" * 64
manifest = {"schema": "goldendb-v6-preflight-v1", "freezeSha256": ref, "assets": assets, "components": components, "rebuild": {"required": True}}
policy = {"schema": oracle.SCHEMA, "freezeSha256": ref, "ruleSource": "Synthetic structure only; budgets in fixture units",
          "assets": [{"id": k, "usable": dict.fromkeys(oracle.UNITS, 4), "maxComponents": 4, "maxDn": 4, "maxPerTenantDn": 4, "sharedDn": True} for k in hosts],
          "components": [{"id": c["id"], "demand": vector, "eligibleHosts": [h["id"] for h in hosts.values() if h["poolId"] == hosts[c["hostId"]]["poolId"] and h["siteId"] == hosts[c["hostId"]]["siteId"]]} for c in components],
          "cases": []}
def case(k, unavailable, kind):
    available = set(hosts) - set(unavailable)
    surviving = {c["id"] for c in components if c["hostId"] in available}
    return {"id": k, "kind": kind, "unavailableHosts": list(unavailable),
            "movable": [c["id"] for c in components if kind == "same-center-rebuild" and c["type"] == "DN" and c["hostId"] not in available],
            "demandOverrides": {i: vector for i in surviving} if kind == "takeover" else {},
            "reservedByHost": dict.fromkeys(sorted(available), zero),
            "minimumMembersByGroup": {c["group"]: 1 for c in components},
            "sharedLinks": [{"hosts": sorted(available), "maxKbps": 1000}]}
policy["cases"].append(case("base", [], "normal"))
for s in ("LOCAL", "METRO"):
    policy["cases"].append(case(s, [h["id"] for h in assets if h["zone"] == s], "takeover"))
for h in hosts.values():
    if h["poolId"] == "DN":
        policy["cases"].append(case(h["id"], [h["id"]], "same-center-rebuild"))
_, items, capacity, cases, baseline = oracle.prepare(manifest, policy)
assert oracle.verify(cases["base"], baseline, items, capacity) is None
rebuild = [r for r in cases.values() if r["kind"] == "same-center-rebuild"]
assert len(assets) == 60 and len(items) == 212 and len(rebuild) == 42
for r in rebuild:
    lost = set(r["_choices"]) - {i for i in items if baseline[i] not in r["unavailableHosts"]}
    assert len(lost) == 4
    # Independent impossibility proof for this fixture: every eligible live host is already full.
    occupied = {h: sum(baseline[i] == h for i in items) for h in hosts}
    for i in lost:
        assert all(occupied[h] == capacity[h]["maxComponents"] for h in r["_choices"][i])
for row in cases.values():
    if row["kind"] == "takeover":
        assignment = {i: baseline[i] for i in row["_choices"]}
        assert oracle.verify(row, assignment, items, capacity) is None
try:
    from ortools.sat.python import cp_model
except ImportError:
    cp_model = None
out = oracle.run(manifest, policy, 2, cp_model)
assert len(out) == 45
if cp_model:
    assert out[0]["status"] in ("OPTIMAL", "FEASIBLE")
    assert all(r["status"] == "INFEASIBLE" for r in out if r["kind"] == "same-center-rebuild")
else:
    assert all(r["status"] == "UNKNOWN" for r in out)
print("PASS independent capacity/identity check for 60 hosts / 212 components / 42 DN failures with 4 saturated slots each; CP-SAT run: " + ("yes" if cp_model else "not installed"))
