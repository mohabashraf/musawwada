"""Input record models (pydantic) and the Dataset bundle the rules operate on.

All records are keyed by an anonymised ``row_id``. No names, national IDs, Iqama
numbers or IBANs are modelled - unknown columns are rejected (``extra="forbid"``).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

Money = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
RowId = Annotated[str, Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")]


class Nationality(StrEnum):
    SAUDI = "SA"
    NON_SAUDI = "NON_SA"


class ContractStatus(StrEnum):
    ACTIVE = "active"
    TERMINATED = "terminated"


class GosiStatus(StrEnum):
    ACTIVE = "active"
    INACTIVE = "inactive"


class _Record(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)

    row_id: RowId
    line: int = Field(default=0, exclude=True)  # 1-based line in the source CSV (header = 1)


class QiwaRecord(_Record):
    """One row of the Qiwa contracts export."""

    nationality: Nationality
    contract_status: ContractStatus
    contract_documented: bool  # contract electronically documented/authenticated on Qiwa
    contract_basic_salary: Money
    job_title: str

    @property
    def is_saudi(self) -> bool:
        return self.nationality is Nationality.SAUDI

    @property
    def is_active(self) -> bool:
        return self.contract_status is ContractStatus.ACTIVE


class GosiRecord(_Record):
    """One row of the GOSI registered-contributors list."""

    status: GosiStatus
    basic_wage: Money
    housing_allowance: Money
    occupation: str

    @property
    def is_active(self) -> bool:
        return self.status is GosiStatus.ACTIVE

    @property
    def contributory_wage(self) -> Decimal:
        # ASSUMPTION: contributory wage = registered basic + housing allowance.
        return self.basic_wage + self.housing_allowance


class MudadRecord(_Record):
    """One row of the Mudad wage-protection (WPS) payroll file."""

    basic_salary: Money
    housing_allowance: Money
    other_allowances: Money
    deductions: Money
    net_salary: Money  # amount actually transferred

    @property
    def expected_net(self) -> Decimal:
        return self.basic_salary + self.housing_allowance + self.other_allowances - self.deductions


@dataclass(frozen=True)
class Dataset:
    qiwa: dict[str, QiwaRecord] = field(default_factory=dict)
    gosi: dict[str, GosiRecord] = field(default_factory=dict)
    mudad: dict[str, MudadRecord] = field(default_factory=dict)

    def all_row_ids(self) -> list[str]:
        return sorted(set(self.qiwa) | set(self.gosi) | set(self.mudad))
