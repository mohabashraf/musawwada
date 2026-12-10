"""Engine: run every rule over a dataset and aggregate the findings."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from wps_check.models import Dataset
from wps_check.rules import ALL_RULES, Finding, Rule, Severity


@dataclass(frozen=True)
class CheckResult:
    rules: tuple[Rule, ...]
    findings: tuple[Finding, ...]
    employees_checked: int

    @property
    def total(self) -> int:
        return len(self.findings)

    @property
    def employees_affected(self) -> int:
        return len({f.row_id for f in self.findings})

    @property
    def has_blockers(self) -> bool:
        return any(f.severity is Severity.CRITICAL for f in self.findings)

    @property
    def counts_by_severity(self) -> dict[Severity, int]:
        counts = dict.fromkeys(sorted(Severity, reverse=True), 0)
        for f in self.findings:
            counts[f.severity] += 1
        return counts

    @property
    def counts_by_rule(self) -> dict[str, int]:
        counts = {r.rule_id: 0 for r in self.rules}
        for f in self.findings:
            counts[f.rule_id] += 1
        return counts

    def by_rule(self) -> dict[str, list[Finding]]:
        grouped: dict[str, list[Finding]] = {r.rule_id: [] for r in self.rules}
        for f in self.findings:
            grouped[f.rule_id].append(f)
        return grouped


def _sort_key(f: Finding) -> tuple[int, str, str]:
    return (-f.severity, f.row_id, f.rule_id)


def run_checks(ds: Dataset, rules: Iterable[Rule] = ALL_RULES) -> CheckResult:
    rules = tuple(rules)
    findings = [f for r in rules for f in r.check(ds)]
    return CheckResult(
        rules=rules,
        findings=tuple(sorted(findings, key=_sort_key)),
        employees_checked=len(ds.all_row_ids()),
    )
