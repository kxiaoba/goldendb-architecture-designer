"""Independent placement QA. No network, install or vendor HA claims."""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path

SCHEMA = "goldendb-placement-qa-v1"
UNITS = ("milliCores", "memoryMiB", "dataMiB", "networkKbps")


def unique_pairs(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise ValueError("duplicate JSON key")
        out[k] = v
    return out


def read(path):
    with path.open("rb") as stream:
        raw = stream.read(4 * 1024 * 1024 + 1)
    if len(raw) > 4 * 1024 * 1024:
        raise ValueError("input exceeds 4 MiB")
    return json.loads(raw, object_pairs_hook=unique_pairs), hashlib.sha256(raw).hexdigest()


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def token(v):
    return isinstance(v, str) and 0 < len(v) <= 2048 and v == v.strip() and not any(ord(x) < 32 for x in v)


def catalog(rows, max_size):
    require(isinstance(rows, list) and 0 < len(rows) <= max_size, "missing catalog or over budget")
    require(all(isinstance(r, dict) and token(r.get("id")) for r in rows), "invalid ID")
    out = {r["id"]: r for r in rows}
    require(len(out) == len(rows), "duplicate ID")
    return out


def quantity(n):
    return type(n) is int and 0 <= n <= 10**12


def vector(v):
    require(isinstance(v, dict) and set(v) == set(UNITS) and all(quantity(v[k]) for k in UNITS), "unknown/invalid integer resource vector")
    return v


def membership(values, universe, allow_empty=False):
    require(isinstance(values, list) and (allow_empty or values) and all(token(v) and v in universe for v in values)
            and len(values) == len(set(values)), "invalid membership or duplicate reference")
    return set(values)


def prepare(manifest, policy):
    digest = manifest.get("freezeSha256")
    require(manifest.get("schema") == "goldendb-v6-preflight-v1" and isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest),
            "invalid preflight or freeze reference")
    require(policy.get("schema") == SCHEMA and policy.get("freezeSha256") == digest and token(policy.get("ruleSource")),
            "rules are missing or bound to another freeze")
    hosts = catalog(manifest.get("assets"), 200)
    items = catalog(manifest.get("components"), 1000)
    zones = {h.get("zone") for h in hosts.values()}
    require(zones and all(token(z) for z in zones), "invalid host zones")
    require(all(x.get("type") in ("CN", "DN", "GTM", "MGR") and x.get("hostId") in hosts and
                hosts[x["hostId"]]["zone"] == x.get("zone") and token(x.get("group")) for x in items.values()), "invalid placement identity")
    capacity = catalog(policy.get("assets"), 200)
    demands = catalog(policy.get("components"), 1000)
    require(set(hosts) == set(capacity) and set(items) == set(demands), "asset/component lists differ")
    for h in capacity.values():
        vector(h.get("usable"))
        require(quantity(h.get("maxComponents")) and quantity(h.get("maxDn")) and quantity(h.get("maxPerTenantDn")) and type(h.get("sharedDn")) is bool,
                "missing or invalid host density and isolation")
    eligible = {}
    for i, row in demands.items():
        vector(row.get("demand"))
        eligible[i] = membership(row.get("eligibleHosts"), hosts)
    cases = catalog(policy.get("cases"), 160)
    baseline = {i: x["hostId"] for i, x in items.items()}
    restore_hosts = set()
    site_cases = set()
    require(sum(c.get("kind") == "normal" for c in cases.values()) == 1, "exactly one normal case required")
    for row in cases.values():
        kind = row.get("kind")
        unavailable = membership(row.get("unavailableHosts"), hosts, True)
        require(kind in ("normal", "takeover", "same-center-rebuild"), "unknown case kind")
        require((kind == "normal") == (not unavailable), "invalid failure scope")
        lost = {i for i in items if baseline[i] in unavailable}
        if kind == "takeover":
            require(all(hosts[h]["zone"] == hosts[next(iter(unavailable))]["zone"] for h in unavailable), "mixed failure domains")
            zone = hosts[next(iter(unavailable))]["zone"]
            require(unavailable == {h for h in hosts if hosts[h]["zone"] == zone}, "center loss scope is incomplete")
            site_cases.add(zone)
        elif kind == "same-center-rebuild":
            require(len(unavailable) == 1 and any(items[i]["type"] == "DN" for i in lost), "rebuild must fail exactly one DN host")
            restore_hosts.update(unavailable)
        active = set(items) - lost
        todo = active if kind == "takeover" else set(items) if kind == "normal" else active | {i for i in lost if items[i]["type"] == "DN"}
        moves = membership(row.get("movable"), todo, True)
        if kind != "normal":
            require(kind != "same-center-rebuild" or moves == todo - active, "existing members must remain pinned during rebuild")
        override = row.get("demandOverrides")
        require(isinstance(override, dict) and set(override) <= todo and (kind != "takeover" or set(override) == todo),
                "takeover needs measured/approved demands for all survivors")
        for v in override.values():
            vector(v)
        reservations = row.get("reservedByHost")
        require(isinstance(reservations, dict) and set(reservations) == set(hosts) - unavailable, "explicit per-host reserves required")
        for v in reservations.values():
            vector(v)
        shared = row.get("sharedLinks")
        require(isinstance(shared, list) and 0 < len(shared) <= 200, "missing shared-network constraints")
        for link in shared:
            membership(link.get("hosts"), set(hosts) - unavailable)
            require(quantity(link.get("maxKbps")), "missing shared-network capacity")
        require(set().union(*(set(link["hosts"]) for link in shared)) == set(hosts) - unavailable, "shared limits must cover each surviving host")
        minima = row.get("minimumMembersByGroup")
        groups = {x["group"] for x in items.values()}
        require(isinstance(minima, dict) and set(minima) == groups and all(quantity(v) and v > 0 for v in minima.values()),
                "declare approved minimum surviving count for each group")
        row["_coverageViolation"] = any(sum(items[i]["group"] == g for i in todo) < n for g, n in minima.items())
        row["_choices"] = {i: sorted(eligible[i] - unavailable if i in moves else eligible[i] & {baseline[i]}) for i in sorted(todo)}
        if kind == "same-center-rebuild":
            for i in todo - active:
                row["_choices"][i] = [h for h in row["_choices"][i] if hosts[h]["zone"] == items[i]["zone"]]
                # Merely a potential surviving source, not proof it can be read or catch up.
                if not any(items[j]["type"] == "DN" and items[j]["group"] == items[i]["group"] for j in active):
                    row["_choices"][i] = []
        row["_resources"] = {i: override.get(i, demands[i]["demand"]) for i in todo}
    require(site_cases == zones, "both center loss scenarios required")
    if manifest.get("rebuild", {}).get("required") is True:
        require(restore_hosts == {baseline[i] for i, x in items.items() if x["type"] == "DN"}, "incomplete DN failure coverage")
    return hosts, items, capacity, cases, baseline


def verify(row, assignment, items, capacity):
    choices = row["_choices"]
    if row["_coverageViolation"]:
        return "approved surviving group count not satisfied"
    if set(assignment) != set(choices) or any(h not in choices[i] for i, h in assignment.items()):
        return "not in allowed hosts, unavailable, or incomplete"
    groups = set()
    for h, reserved in row["reservedByHost"].items():
        members = [i for i, target in assignment.items() if target == h]
        cap = capacity[h]
        if any(reserved[k] + sum(row["_resources"][i][k] for i in members) > cap["usable"][k] for k in UNITS):
            return "host resource exceeded"
        if len(members) > cap["maxComponents"]:
            return "total component density exceeded"
        dn = [i for i in members if items[i]["type"] == "DN"]
        tenants = {items[i].get("tenantId") for i in dn}
        if len(dn) > cap["maxDn"] or any(not token(t) or sum(items[i]["tenantId"] == t for i in dn) > cap["maxPerTenantDn"] for t in tenants) or (not cap["sharedDn"] and len(tenants) > 1):
            return "DN density or pool isolation exceeded"
        for i in members:
            x = items[i]
            key = (h, x["type"], x["group"])
            if x["type"] in ("DN", "GTM") and key in groups:
                return "replica anti-affinity violated"
            groups.add(key)
    for link in row["sharedLinks"]:
        if sum(row["_resources"][i]["networkKbps"] for i, h in assignment.items() if h in link["hosts"]) > link["maxKbps"]:
            return "shared bandwidth exceeded"
    return None


def solve(cp, row, items, capacity, seconds):
    model = cp.CpModel()
    if row["_coverageViolation"]:
        model.Add(False)
    choices = row["_choices"]
    if sum(map(len, choices.values())) > 100000:
        return {"status": "UNKNOWN", "reason": "model variable limit"}
    vars_ = {(i, h): model.NewBoolVar(f"p{ix}_{jx}") for ix, (i, ys) in enumerate(choices.items()) for jx, h in enumerate(ys)}
    for i, ys in choices.items():
        model.Add(sum(vars_[i, h] for h in ys) == 1)
    for h, reserved in row["reservedByHost"].items():
        at = [(i, var) for (i, target), var in vars_.items() if h == target]
        model.Add(sum(var for _, var in at) <= capacity[h]["maxComponents"])
        for k in UNITS:
            model.Add(sum(var * row["_resources"][i][k] for i, var in at) + reserved[k] <= capacity[h]["usable"][k])
        by_group, by_tenant = {}, {}
        for i, var in at:
            x = items[i]
            if x["type"] in ("DN", "GTM"):
                by_group.setdefault((x["type"], x["group"]), []).append(var)
            if x["type"] == "DN":
                by_tenant.setdefault(x.get("tenantId"), []).append(var)
        for vs in by_group.values():
            model.Add(sum(vs) <= 1)
        model.Add(sum(v for vs in by_tenant.values() for v in vs) <= capacity[h]["maxDn"])
        selected = []
        for ix, (tenant, vs) in enumerate(by_tenant.items()):
            model.Add(sum(vs) <= capacity[h]["maxPerTenantDn"])
            if not token(tenant):
                model.Add(sum(vs) == 0)
            if not capacity[h]["sharedDn"]:
                used = model.NewBoolVar(f"tenant_{h}_{ix}")
                model.AddMaxEquality(used, vs)
                selected.append(used)
        if not capacity[h]["sharedDn"]:
            model.Add(sum(selected) <= 1)
    for link in row["sharedLinks"]:
        allowed = set(link["hosts"])
        model.Add(sum(v * row["_resources"][i]["networkKbps"] for (i, h), v in vars_.items() if h in allowed) <= link["maxKbps"])
    solver = cp.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = seconds
    result = solver.Solve(model)
    status = solver.StatusName(result)
    output = {"status": status}
    if status in ("FEASIBLE", "OPTIMAL"):
        proposed = {i: h for (i, h), variable in vars_.items() if solver.Value(variable)}
        violation = verify(row, proposed, items, capacity)
        if violation:
            return {"status": "MODEL_INVALID", "reason": violation}
        output["placements"] = proposed
    return output


def run(manifest, policy, seconds, cp=None):
    _, items, capacity, cases, baseline = prepare(manifest, policy)
    out = []
    for case_id, row in cases.items():
        result = {"status": "UNKNOWN", "reason": "OR-Tools not installed"} if cp is None else solve(cp, row, items, capacity, seconds)
        if row["kind"] == "normal":
            result["baselineViolation"] = verify(row, baseline, items, capacity)
        if row["kind"] == "same-center-rebuild":
            lost = sum(baseline[i] in row["unavailableHosts"] for i in row["_choices"])
            result["lostSlots"] = lost
            # No partial solve: the count of lost slots is not the minimum shortage or a host count.
        out.append({"caseId": case_id, "kind": row["kind"], **result})
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("manifest", type=Path)
    p.add_argument("policy", type=Path)
    p.add_argument("--seconds-per-case", type=float, default=2)
    args = p.parse_args()
    cp = None
    version = None
    try:
        import ortools
        from ortools.sat.python import cp_model
        cp, version = cp_model, ortools.__version__
    except ImportError:
        pass
    try:
        require(math.isfinite(args.seconds_per_case) and 0 < args.seconds_per_case <= 10, "invalid per-case budget")
        manifest, manifest_hash = read(args.manifest)
        policy, policy_hash = read(args.policy)
        out = {"freezeSha256": manifest.get("freezeSha256"), "manifestFileSha256": manifest_hash, "policyFileSha256": policy_hash,
               "solverVersion": version, "cases": run(manifest, policy, args.seconds_per_case, cp), "canDeploy": False}
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        out = {"status": "MODEL_INVALID", "reason": str(exc), "canDeploy": False}
    print(json.dumps(out, ensure_ascii=False, indent=2))
    if "status" in out or not cp or any(x["status"] in ("UNKNOWN", "MODEL_INVALID") for x in out.get("cases", [])):
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
