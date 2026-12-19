#!/usr/bin/env python3
"""删掉「参考解跑不出期望」的复杂用例，保证留下的复杂用例都有参考答案。

背景：`lc_complex.py` 按示例形状造复杂输入，但有些题需要更特殊的结构
（数独棋盘、特定图、树的重建…），随机造出来的输入参考解会直接报错。
这类用例没有 expected，前端只能「只运行不判定」，跟用户要的「所有用例都有
参考答案」不符 —— 所以跑完 `gen_ref_solutions.py --recompute` 后跑这个脚本，
把没有期望的复杂用例剔掉。

边界用例（没有 complex 字段）不动：它们原本就有「越界只运行」的设计。

用法：
    python tools/prune_unanswered_complex.py --dry-run
    python tools/prune_unanswered_complex.py
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
EDGES = DATA / "edge_cases.json"
REFS = DATA / "ref_solutions"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    edges = json.loads(EDGES.read_text(encoding="utf-8"))
    refs = {p.stem for p in REFS.glob("*.json") if not p.name.startswith("_")}
    expected_by_no: dict[str, dict] = {}
    for no in refs:
        try:
            expected_by_no[no] = json.loads(
                (REFS / f"{no}.json").read_text(encoding="utf-8")
            ).get("expected") or {}
        except (OSError, json.JSONDecodeError):
            expected_by_no[no] = {}

    before_complex = before_expected = 0
    after_complex = after_expected = 0
    dropped_problems: list[str] = []
    out: dict[str, list[dict]] = {}
    for no, cases in edges.items():
        expected = expected_by_no.get(no, {})
        kept: list[dict] = []
        for case in cases:
            if case.get("complex"):
                before_complex += 1
                if expected.get(case.get("call") or ""):
                    before_expected += 1
                    kept.append(case)
                continue
            kept.append(case)
        if cases and any(c.get("complex") for c in cases) and not any(
            c.get("complex") for c in kept
        ):
            dropped_problems.append(no)
        out[no] = kept
        after_complex += sum(1 for c in kept if c.get("complex"))
        after_expected += sum(
            1 for c in kept if c.get("complex") and expected.get(c.get("call") or "")
        )

    stats = {
        "complexBefore": before_complex,
        "complexExpectedBefore": before_expected,
        "complexAfter": after_complex,
        "complexExpectedAfter": after_expected,
        "problemsLosingAllComplex": len(dropped_problems),
        "totalCasesAfter": sum(len(v) for v in out.values()),
    }
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    if args.dry_run:
        return
    EDGES.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {EDGES} ({EDGES.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
