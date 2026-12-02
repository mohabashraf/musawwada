"""CSV loaders: parse and validate the three inputs into pydantic records."""

from __future__ import annotations

import csv
from pathlib import Path

from pydantic import BaseModel, ValidationError

from wps_check.models import Dataset, GosiRecord, MudadRecord, QiwaRecord


class InputError(ValueError):
    """Raised when an input file is malformed. Message lists every problem found."""

    def __init__(self, source: str, problems: list[str]) -> None:
        self.source = source
        self.problems = problems
        super().__init__(f"{source}: " + "; ".join(problems))


def _load[T: BaseModel](path: Path | str, model: type[T]) -> dict[str, T]:
    path = Path(path)
    source = path.name
    with path.open(encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        if reader.fieldnames is None:
            raise InputError(source, ["file is empty (no header row)"])
        header = [h.strip() for h in reader.fieldnames]
        expected = [n for n in model.model_fields if n != "line"]
        problems: list[str] = []
        missing = [c for c in expected if c not in header]
        if missing:
            problems.append(f"missing column(s): {', '.join(missing)}")
        unexpected = [c for c in header if c not in expected]
        if unexpected:
            problems.append(
                f"unexpected column(s): {', '.join(unexpected)} "
                "(only anonymised fields are accepted - no names/IDs/IBANs)"
            )
        if problems:
            raise InputError(source, problems)

        records: dict[str, T] = {}
        for line, raw in enumerate(reader, start=2):
            data = {k.strip(): (v or "").strip() for k, v in raw.items() if k is not None}
            try:
                rec = model.model_validate({**data, "line": line})
            except ValidationError as err:
                for e in err.errors():
                    loc = ".".join(str(p) for p in e["loc"])
                    problems.append(f"line {line}: {loc}: {e['msg']}")
                continue
            row_id = rec.row_id  # type: ignore[attr-defined]
            if row_id in records:
                problems.append(f"line {line}: duplicate row_id {row_id!r}")
                continue
            records[row_id] = rec
    if problems:
        raise InputError(source, problems)
    return records


def load_qiwa(path: Path | str) -> dict[str, QiwaRecord]:
    return _load(path, QiwaRecord)


def load_gosi(path: Path | str) -> dict[str, GosiRecord]:
    return _load(path, GosiRecord)


def load_mudad(path: Path | str) -> dict[str, MudadRecord]:
    return _load(path, MudadRecord)


def load_dataset(qiwa: Path | str, gosi: Path | str, mudad: Path | str) -> Dataset:
    return Dataset(qiwa=load_qiwa(qiwa), gosi=load_gosi(gosi), mudad=load_mudad(mudad))
