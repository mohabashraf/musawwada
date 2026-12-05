"""Browser bridge for wps_check: run the tested rule engine on three CSV texts, return JSON.

Runs inside Pyodide (Python compiled to WebAssembly) in the visitor's browser. The CSV texts are
written to Pyodide's in-memory file system - nothing leaves the device. The same function is
tested with pytest (tests/test_wps_bridge.py) against the package in src/wps_check.
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path

from wps_check.engine import run_checks
from wps_check.loaders import InputError, load_gosi, load_mudad, load_qiwa

FILES = {
    "mudad": ("mudad_wps.csv", load_mudad),
    "qiwa": ("qiwa_contracts.csv", load_qiwa),
    "gosi": ("gosi_wages.csv", load_gosi),
}


def check_csv_texts(mudad: str, qiwa: str, gosi: str) -> dict:
    """Return {"ok": True, ...summary, "findings": [...]} or {"ok": False, "errors": [...]}."""
    texts = {"mudad": mudad, "qiwa": qiwa, "gosi": gosi}
    loaded: dict[str, dict] = {}
    errors: list[dict] = []
    with tempfile.TemporaryDirectory() as tmp:
        for key, (name, loader) in FILES.items():
            path = Path(tmp) / name
            path.write_text(texts[key], encoding="utf-8")
            try:
                loaded[key] = loader(path)
            except InputError as err:
                errors.append({"file": key, "problems": err.problems})
    if errors:
        return {"ok": False, "errors": errors}

    from wps_check.models import Dataset

    result = run_checks(Dataset(qiwa=loaded["qiwa"], gosi=loaded["gosi"], mudad=loaded["mudad"]))
    counts_rule = result.counts_by_rule
    return {
        "ok": True,
        "employees_checked": result.employees_checked,
        "total": result.total,
        "employees_affected": result.employees_affected,
        "has_blockers": result.has_blockers,
        "counts_by_severity": [
            {"severity": int(s), "label_ar": s.label_ar, "label_en": s.label_en, "count": n}
            for s, n in result.counts_by_severity.items()
        ],
        "rules": [
            {
                "rule_id": r.rule_id,
                "title_ar": r.title_ar,
                "title_en": r.title_en,
                "severity": int(r.severity),
                "basis": r.basis.value,
                "basis_ar": r.basis.label_ar,
                "basis_en": r.basis.label_en,
                "count": counts_rule[r.rule_id],
            }
            for r in result.rules
        ],
        "findings": [
            {
                "rule_id": f.rule_id,
                "severity": int(f.severity),
                "severity_ar": f.severity.label_ar,
                "severity_en": f.severity.label_en,
                "row_id": f.row_id,
                "explanation_ar": f.explanation_ar,
                "explanation_en": f.explanation_en,
                "fix_ar": list(f.fix_ar),
                "fix_en": list(f.fix_en),
            }
            for f in result.findings
        ],
    }


def check_csv_texts_json(mudad: str, qiwa: str, gosi: str) -> str:
    return json.dumps(check_csv_texts(mudad, qiwa, gosi), ensure_ascii=False)
