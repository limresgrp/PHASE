"""Resolve saved OR-block selections against canonical cluster residue keys."""
import re


def _resid_from_key(key):
    match = re.search(r"(-?\d+)(?!.*\d)", str(key or ""))
    return int(match.group(1)) if match else None


def selected_residue_indices_from_setup(payload: dict, residue_keys: list[str]) -> set[int]:
    key_to_idx = {str(k): i for i, k in enumerate(residue_keys)}
    resid_to_idx: dict[int, int] = {}
    for i, key in enumerate(residue_keys):
        resid = _resid_from_key(str(key))
        if resid is not None and resid not in resid_to_idx:
            resid_to_idx[resid] = i
    selected: set[int] = set()
    blocks = payload.get("blocks") if isinstance(payload.get("blocks"), list) else []
    for block in blocks:
        if not isinstance(block, dict):
            continue
        for raw in block.get("residue_indices") or []:
            try:
                idx = int(raw)
            except Exception:
                continue
            if 0 <= idx < len(residue_keys):
                selected.add(idx)
        for raw in block.get("residue_keys") or []:
            idx = key_to_idx.get(str(raw))
            if idx is not None:
                selected.add(idx)
        for raw in block.get("residues") or []:
            try:
                resid = int(raw)
            except Exception:
                continue
            idx = resid_to_idx.get(resid)
            if idx is not None:
                selected.add(idx)
        start = block.get("start")
        end = block.get("end")
        if start is not None and end is not None:
            try:
                a, b = int(start), int(end)
            except Exception:
                continue
            if a > b:
                a, b = b, a
            for resid in range(a, b + 1):
                idx = resid_to_idx.get(resid)
                if idx is not None:
                    selected.add(idx)
    return selected

