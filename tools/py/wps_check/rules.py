"""Reconciliation rules - each rule is a small pure function ``Dataset -> list[Finding]``.

Source labels (see README "Rule sources" for links):
  OFFICIAL   - stated by MHRSD / the Wage Protection programme or the Qiwa/Nitaqat announcement.
  SECONDARY  - reported by PRO offices / advisers; plausible but not confirmed by a regulator.
  UNVERIFIED - vendor claim only; reported as a warning and must be confirmed with the client.

Every threshold below is a parameter-free constant on purpose: this is a sample, and the
exact tolerances are to be confirmed with the client before any real use.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from enum import IntEnum, StrEnum

from wps_check.models import Dataset


class Severity(IntEnum):
    """Higher value = more urgent. Order is used for sorting."""

    WARNING = 1
    MEDIUM = 2
    HIGH = 3
    CRITICAL = 4

    @property
    def label_en(self) -> str:
        return {1: "Warning", 2: "Medium", 3: "High", 4: "Critical"}[self.value]

    @property
    def label_ar(self) -> str:
        return {1: "تنبيه", 2: "متوسط", 3: "مرتفع", 4: "حرج"}[self.value]


class Basis(StrEnum):
    OFFICIAL = "official"
    SECONDARY = "secondary"
    UNVERIFIED = "unverified"

    @property
    def label_en(self) -> str:
        return {
            "official": "Official source",
            "secondary": "Secondary source (PRO/adviser)",
            "unverified": "Unverified - confirm with client",
        }[self.value]

    @property
    def label_ar(self) -> str:
        return {
            "official": "مصدر رسمي",
            "secondary": "مصدر ثانوي (مكاتب خدمات/مستشارون)",
            "unverified": "غير مؤكد - يُؤكَّد مع العميل",
        }[self.value]


@dataclass(frozen=True)
class Finding:
    rule_id: str
    severity: Severity
    row_id: str
    explanation_ar: str
    explanation_en: str
    fix_ar: tuple[str, ...]
    fix_en: tuple[str, ...]


RuleFn = Callable[[Dataset], list[Finding]]


@dataclass(frozen=True)
class Rule:
    rule_id: str
    title_ar: str
    title_en: str
    severity: Severity
    basis: Basis
    check: RuleFn


def sar(amount: Decimal) -> str:
    return f"{amount:,.2f}"


_REGISTRY: list[Rule] = []


def rule(rule_id: str, *, title_ar: str, title_en: str, severity: Severity, basis: Basis):
    """Register a rule function with its metadata; the function itself stays pure."""

    def deco(fn: RuleFn) -> RuleFn:
        _REGISTRY.append(Rule(rule_id, title_ar, title_en, severity, basis, fn))
        return fn

    return deco


# --------------------------------------------------------------------------------------------
# R1 - OFFICIAL (MHRSD Wage Protection programme): a violation is counted when the basic
# salary in the WPS file differs from the wage registered at GOSI.
# --------------------------------------------------------------------------------------------
@rule(
    "R1",
    title_ar="الراتب الأساسي في مُدد لا يطابق الأجر المسجّل في التأمينات",
    title_en="Mudad basic salary differs from GOSI-registered wage",
    severity=Severity.HIGH,
    basis=Basis.OFFICIAL,
)
def r1_basic_vs_gosi_wage(ds: Dataset) -> list[Finding]:
    out = []
    for rid, m in ds.mudad.items():
        g = ds.gosi.get(rid)
        if g is None or m.basic_salary == g.basic_wage:
            continue
        out.append(
            Finding(
                "R1",
                Severity.HIGH,
                rid,
                explanation_ar=(
                    f"الراتب الأساسي في ملف مُدد ({sar(m.basic_salary)} ريال) لا يطابق "
                    f"الأجر الأساسي المسجّل في التأمينات الاجتماعية ({sar(g.basic_wage)} "
                    "ريال). تُحتسب هذه الحالة مخالفة في نسبة الالتزام بحماية الأجور."
                ),
                explanation_en=(
                    f"Basic salary in the Mudad file ({sar(m.basic_salary)} SAR) does not "
                    f"match the basic wage registered at GOSI ({sar(g.basic_wage)} SAR). "
                    "This is counted as a WPS compliance violation."
                ),
                fix_ar=(
                    "تحقّق أي القيمتين هي الصحيحة وفق العقد.",
                    "إن كان أجر التأمينات قديماً: حدّث الأجر في منصة التأمينات قبل رفع الملف.",
                    "إن كان ملف مُدد خاطئاً: صحّح الراتب الأساسي في الملف ثم أعد التحقق.",
                ),
                fix_en=(
                    "Confirm which figure is correct per the contract.",
                    "If the GOSI wage is outdated: update it on the GOSI portal before upload.",
                    "If the Mudad file is wrong: correct the basic salary and re-run this check.",
                ),
            )
        )
    return out


# --------------------------------------------------------------------------------------------
# R2 - OFFICIAL (MHRSD Wage Protection programme): a record is rejected when the total
# paid does not equal basic + housing + other allowances - deductions.
# --------------------------------------------------------------------------------------------
@rule(
    "R2",
    title_ar="إجمالي الراتب في مُدد لا يساوي مجموع مكوّناته",
    title_en="Mudad total does not equal its components",
    severity=Severity.CRITICAL,
    basis=Basis.OFFICIAL,
)
def r2_total_arithmetic(ds: Dataset) -> list[Finding]:
    out = []
    for rid, m in ds.mudad.items():
        if m.net_salary == m.expected_net:
            continue
        out.append(
            Finding(
                "R2",
                Severity.CRITICAL,
                rid,
                explanation_ar=(
                    f"صافي الراتب في ملف مُدد ({sar(m.net_salary)} ريال) لا يساوي "
                    "الأساسي + السكن + البدلات الأخرى − الاستقطاعات "
                    f"({sar(m.expected_net)} ريال). قد يُرفض هذا السجل عند الرفع."
                ),
                explanation_en=(
                    f"Net salary in the Mudad file ({sar(m.net_salary)} SAR) does not "
                    "equal basic + housing + other allowances - deductions "
                    f"({sar(m.expected_net)} SAR). The record may be rejected on upload."
                ),
                fix_ar=(
                    "راجع مكوّنات الراتب (الأساسي، السكن، البدلات، الاستقطاعات) في نظام الرواتب.",
                    "صحّح القيمة الخاطئة بحيث يساوي الصافي مجموع المكوّنات.",
                    "أعد تصدير الملف ثم أعد التحقق قبل الرفع.",
                ),
                fix_en=(
                    "Review the salary components (basic, housing, allowances, deductions) "
                    "in payroll.",
                    "Correct the wrong value so net equals the sum of components.",
                    "Re-export the file and re-run this check before upload.",
                ),
            )
        )
    return out


# --------------------------------------------------------------------------------------------
# R3 - OFFICIAL thresholds (MHRSD Wage Protection programme): paying more than 20% above the
# GOSI-registered wage, or deducting more than 50% of it, is flagged.
# ASSUMPTION: the base for the 120% test is the GOSI contributory wage (basic + housing) and
# the base for the 50% test is the GOSI-registered basic wage; boundaries are exclusive.
# --------------------------------------------------------------------------------------------
OVERPAY_RATIO = Decimal("1.20")
DEDUCTION_RATIO = Decimal("0.50")


@rule(
    "R3",
    title_ar="مبلغ مدفوع أو استقطاع خارج الحدود المسموحة",
    title_en="Paid amount or deductions outside allowed limits",
    severity=Severity.MEDIUM,
    basis=Basis.OFFICIAL,
)
def r3_pay_and_deduction_limits(ds: Dataset) -> list[Finding]:
    out = []
    for rid, m in ds.mudad.items():
        g = ds.gosi.get(rid)
        if g is None:
            continue
        cap = g.contributory_wage * OVERPAY_RATIO
        if m.net_salary > cap:
            out.append(
                Finding(
                    "R3",
                    Severity.MEDIUM,
                    rid,
                    explanation_ar=(
                        f"المبلغ المدفوع ({sar(m.net_salary)} ريال) يتجاوز 120% من الأجر "
                        f"المسجّل في التأمينات ({sar(g.contributory_wage)} ريال، الحد "
                        f"{sar(cap)} ريال). قد يُرصد كملاحظة على الملف."
                    ),
                    explanation_en=(
                        f"Amount paid ({sar(m.net_salary)} SAR) exceeds 120% of the "
                        f"GOSI-registered wage ({sar(g.contributory_wage)} SAR, limit "
                        f"{sar(cap)} SAR). This may be flagged on the file."
                    ),
                    fix_ar=(
                        "تأكّد إن كان المبلغ الإضافي مكافأة أو مستحقات لمرة واحدة.",
                        "إن كان الأجر قد ارتفع فعلاً: حدّث الأجر في التأمينات والعقد في قوى.",
                        "احتفظ بمستند يبرّر الدفعة لعرضه عند الاعتراض.",
                    ),
                    fix_en=(
                        "Check whether the extra amount is a one-off bonus or settlement.",
                        "If pay has genuinely increased: update the GOSI wage and Qiwa contract.",
                        "Keep supporting documents in case the flag needs to be justified.",
                    ),
                )
            )
        limit = g.basic_wage * DEDUCTION_RATIO
        if m.deductions > limit:
            out.append(
                Finding(
                    "R3",
                    Severity.MEDIUM,
                    rid,
                    explanation_ar=(
                        f"الاستقطاعات ({sar(m.deductions)} ريال) تتجاوز 50% من الأجر "
                        f"الأساسي المسجّل في التأمينات (الحد {sar(limit)} ريال)."
                    ),
                    explanation_en=(
                        f"Deductions ({sar(m.deductions)} SAR) exceed 50% of the "
                        f"GOSI-registered basic wage (limit {sar(limit)} SAR)."
                    ),
                    fix_ar=(
                        "راجع سبب الاستقطاع (سلفة، غياب، جزاء) ومستنده النظامي.",
                        "وزّع الاستقطاع على أكثر من شهر إن أمكن ليبقى ضمن الحد.",
                        "احتفظ بموافقة الموظف أو المستند المبرّر.",
                    ),
                    fix_en=(
                        "Review the reason for the deduction (loan, absence, penalty) and its "
                        "legal basis.",
                        "Spread the deduction over several months to stay within the limit.",
                        "Keep the employee's consent or the supporting document on file.",
                    ),
                )
            )
    return out


# --------------------------------------------------------------------------------------------
# R4 - SECONDARY (PRO offices, e.g. Holool2030: leavers whose Qiwa contracts were never closed
# are a common cause of WPS notes). ASSUMPTION: paying someone with no active Qiwa contract is
# a mismatch the client must resolve before upload.
# --------------------------------------------------------------------------------------------
@rule(
    "R4",
    title_ar="موظف في ملف مُدد وليس له عقد نشط في قوى",
    title_en="In Mudad file but not active in Qiwa",
    severity=Severity.HIGH,
    basis=Basis.SECONDARY,
)
def r4_paid_but_not_active_in_qiwa(ds: Dataset) -> list[Finding]:
    out = []
    for rid in ds.mudad:
        q = ds.qiwa.get(rid)
        if q is not None and q.is_active:
            continue
        if q is None:
            why_ar, why_en = "لا يوجد له عقد في قوى", "has no contract in Qiwa"
        else:
            why_ar, why_en = "عقده في قوى منتهٍ", "has a terminated contract in Qiwa"
        out.append(
            Finding(
                "R4",
                Severity.HIGH,
                rid,
                explanation_ar=f"الموظف مُدرج في ملف مُدد لكنه {why_ar}.",
                explanation_en=f"The employee is in the Mudad file but {why_en}.",
                fix_ar=(
                    "إن كان الموظف قد غادر: احذفه من ملف مُدد لهذا الشهر (عدا المستحقات النهائية).",
                    "إن كان ما زال على رأس العمل: وثّق أو جدّد عقده في قوى أولاً.",
                    "طابق تاريخ انتهاء العقد في قوى مع آخر شهر صُرف فيه الراتب.",
                ),
                fix_en=(
                    "If the employee has left: remove them from this month's Mudad file "
                    "(except final settlement).",
                    "If still employed: document or renew the contract in Qiwa first.",
                    "Align the Qiwa end date with the last month the salary was paid.",
                ),
            )
        )
    return out


# --------------------------------------------------------------------------------------------
# R5 - OFFICIAL (MHRSD announcement, effective 15 April 2026): Nitaqat Saudization is calculated
# only from employment contracts electronically documented on Qiwa. A Saudi employee whose
# active contract is not documented does not count toward the Nitaqat rate.
# (Official sources say Saudis; some secondary sources also mention non-Saudis - not applied.)
# --------------------------------------------------------------------------------------------
@rule(
    "R5",
    title_ar="موظف سعودي بعقد غير موثّق في قوى (لا يُحتسب في نطاقات)",
    title_en="Saudi employee without a documented Qiwa contract (not counted in Nitaqat)",
    severity=Severity.HIGH,
    basis=Basis.OFFICIAL,
)
def r5_saudi_contract_not_documented(ds: Dataset) -> list[Finding]:
    return [
        Finding(
            "R5",
            Severity.HIGH,
            rid,
            explanation_ar=(
                "موظف سعودي عقده نشط لكنه غير موثّق إلكترونياً في منصة قوى. منذ "
                "15 أبريل 2026 لا يُحتسب في نسبة التوطين في نطاقات، مما قد يؤثر على "
                "تصنيف المنشأة."
            ),
            explanation_en=(
                "Saudi employee with an active contract that is not electronically "
                "documented on Qiwa. Since 15 April 2026 they do not count toward the "
                "Nitaqat Saudization rate, which may affect the establishment's band."
            ),
            fix_ar=(
                "أنشئ العقد أو وثّقه في منصة قوى.",
                "تابع موافقة الموظف على العقد عبر حسابه في قوى.",
                "بعد التوثيق راجع نسبة التوطين في نطاقات.",
            ),
            fix_en=(
                "Create or document the contract on Qiwa.",
                "Follow up so the employee approves the contract from their Qiwa account.",
                "After documentation, re-check the Nitaqat Saudization rate.",
            ),
        )
        for rid, q in ds.qiwa.items()
        if q.is_saudi and q.is_active and not q.contract_documented
    ]


# --------------------------------------------------------------------------------------------
# R6 - SECONDARY. The MHRSD programme compares the WPS file with GOSI data (official) and the
# wage-monitoring system escalates unpaid wages (DLA Piper summary). ASSUMPTION: anyone active
# in Qiwa or GOSI but absent from this month's Mudad file is an unreported wage.
# LIMITATION: new expat hires (first 90 days) are excluded officially; hire dates are not in
# the inputs, so this sample cannot apply that exclusion.
# --------------------------------------------------------------------------------------------
@rule(
    "R6",
    title_ar="موظف نشط في قوى/التأمينات وغير موجود في ملف مُدد",
    title_en="Active in Qiwa/GOSI but missing from the Mudad file",
    severity=Severity.HIGH,
    basis=Basis.SECONDARY,
)
def r6_active_but_missing_from_mudad(ds: Dataset) -> list[Finding]:
    out = []
    for rid in ds.all_row_ids():
        if rid in ds.mudad:
            continue
        q, g = ds.qiwa.get(rid), ds.gosi.get(rid)
        where_en = [n for n, r in (("Qiwa", q), ("GOSI", g)) if r is not None and r.is_active]
        if not where_en:
            continue
        where_ar = " و".join({"Qiwa": "قوى", "GOSI": "التأمينات"}[w] for w in where_en)
        out.append(
            Finding(
                "R6",
                Severity.HIGH,
                rid,
                explanation_ar=(
                    f"الموظف نشط في {where_ar} لكنه غير موجود في ملف مُدد، أي أن أجره لهذا "
                    "الشهر غير مُبلّغ عنه."
                ),
                explanation_en=(
                    f"The employee is active in {' and '.join(where_en)} but missing "
                    "from the Mudad file, so this month's wage is not reported."
                ),
                fix_ar=(
                    "إن كان الموظف على رأس العمل: أضفه إلى ملف مُدد قبل الرفع.",
                    "إن كان قد غادر: أنهِ العقد في قوى واستبعده من التأمينات.",
                    "إن كان موظفاً وافداً جديداً (أقل من 90 يوماً): وثّق تاريخ مباشرته.",
                ),
                fix_en=(
                    "If still employed: add them to the Mudad file before upload.",
                    "If they have left: close the Qiwa contract and end the GOSI registration.",
                    "If a new expat hire (under 90 days): record the start date as evidence.",
                ),
            )
        )
    return out


# --------------------------------------------------------------------------------------------
# R7 - SECONDARY (PRO office Holool2030 calls a salary transfer that does not match the Qiwa
# contract "the most common cause" of a WPS violation). Not confirmed by a regulator.
# --------------------------------------------------------------------------------------------
@rule(
    "R7",
    title_ar="راتب العقد في قوى لا يطابق الراتب الأساسي في مُدد",
    title_en="Qiwa contract salary differs from Mudad basic salary",
    severity=Severity.MEDIUM,
    basis=Basis.SECONDARY,
)
def r7_contract_salary_vs_mudad(ds: Dataset) -> list[Finding]:
    out = []
    for rid, m in ds.mudad.items():
        q = ds.qiwa.get(rid)
        if q is None or q.contract_basic_salary == m.basic_salary:
            continue
        out.append(
            Finding(
                "R7",
                Severity.MEDIUM,
                rid,
                explanation_ar=(
                    f"الراتب الأساسي في عقد قوى ({sar(q.contract_basic_salary)} ريال) لا "
                    f"يطابق الراتب الأساسي في ملف مُدد ({sar(m.basic_salary)} ريال)."
                ),
                explanation_en=(
                    f"Basic salary in the Qiwa contract ({sar(q.contract_basic_salary)} "
                    f"SAR) does not match the basic salary in the Mudad file "
                    f"({sar(m.basic_salary)} SAR)."
                ),
                fix_ar=(
                    "تحقّق من آخر تعديل معتمد على العقد.",
                    "إن تغيّر الراتب: حدّث العقد في قوى (يتطلب موافقة الموظف).",
                    "وإلا فصحّح الراتب الأساسي في ملف مُدد.",
                ),
                fix_en=(
                    "Check the latest approved amendment to the contract.",
                    "If pay changed: update the Qiwa contract (requires employee approval).",
                    "Otherwise correct the basic salary in the Mudad file.",
                ),
            )
        )
    return out


# --------------------------------------------------------------------------------------------
# R8 - UNVERIFIED (vendor claim, Jobbatical: work permits suspended when GOSI does not match the
# Qiwa job title). Not confirmed by a regulator, so reported as a WARNING only.
# Comparison is exact after trimming and case-folding; occupation code mapping is out of scope.
# --------------------------------------------------------------------------------------------
def _norm(text: str) -> str:
    return " ".join(text.split()).casefold()


@rule(
    "R8",
    title_ar="المسمى الوظيفي في قوى لا يطابق المهنة في التأمينات (قاعدة غير مؤكدة)",
    title_en="Qiwa job title differs from GOSI occupation (unverified rule)",
    severity=Severity.WARNING,
    basis=Basis.UNVERIFIED,
)
def r8_job_title_vs_gosi_occupation(ds: Dataset) -> list[Finding]:
    out = []
    for rid, q in ds.qiwa.items():
        g = ds.gosi.get(rid)
        if g is None or _norm(q.job_title) == _norm(g.occupation):
            continue
        out.append(
            Finding(
                "R8",
                Severity.WARNING,
                rid,
                explanation_ar=(
                    f"المسمى الوظيفي في قوى («{q.job_title}») يختلف عن المهنة في "
                    f"التأمينات («{g.occupation}»). قاعدة غير مؤكدة من جهة رسمية - "
                    "تنبيه فقط."
                ),
                explanation_en=(
                    f"Job title in Qiwa ('{q.job_title}') differs from the GOSI "
                    f"occupation ('{g.occupation}'). Unverified rule - warning only."
                ),
                fix_ar=(
                    "تحقّق أي المسميين يطابق العمل الفعلي ورخصة العمل.",
                    "وحّد المهنة في قوى والتأمينات إن ثبت الاختلاف.",
                ),
                fix_en=(
                    "Check which title matches the actual role and the work permit.",
                    "Align the occupation in Qiwa and GOSI if they genuinely differ.",
                ),
            )
        )
    return out


ALL_RULES: tuple[Rule, ...] = tuple(_REGISTRY)
RULES_BY_ID: dict[str, Rule] = {r.rule_id: r for r in ALL_RULES}
