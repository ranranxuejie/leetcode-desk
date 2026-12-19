#!/usr/bin/env python3
"""题面约束解析（`app/src/lib/constraints.ts` 的 Python 版）。

边界/复杂用例在生成期就要按题面约束筛一遍 —— 前端那层过滤只是兜底，
不该让「空数组 / n=0 / 越界哨兵」这类输入流进数据。这里只认
「参数（或它的 .length / [i]）夹在数字之间」的写法，认不出来就不产生规则
（保守：宁可不筛，也别把合法用例判成越界）。

用法：
    from lc_constraints import parse_constraints, out_of_constraint_reason

    rules = parse_constraints(html, meta["params"])
    why = out_of_constraint_reason(call, rules)   # None = 没越界
"""
from __future__ import annotations

import re

NUM = r"(-?(?:\d+(?:\.\d+)?(?:\s*\^\s*\d+|e[+-]?\d+)?))"

OPTIONAL_RE = re.compile(r"^Optional\s*\[\s*(.+?)\s*\]$", re.I)


def norm_type(raw: str) -> str:
    text = re.sub(r"\s+", "", raw or "")
    for _ in range(3):
        m = OPTIONAL_RE.match(text)
        if not m:
            break
        text = m.group(1)
    return text


def flatten(html: str) -> str:
    """把题面 HTML 压成「一行一条约束」的纯文本，同时把 <sup> 变 ^。"""
    text = html or ""
    text = re.sub(r"<sup[^>]*>", "^", text, flags=re.I)
    text = re.sub(r"</sup>", "", text, flags=re.I)
    text = re.sub(r"<li[^>]*>", "\n", text, flags=re.I)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    for src, dst in [
        ("&lt;", "<"), ("&gt;", ">"), ("&le;", "<="), ("&ge;", ">="),
        ("&nbsp;", " "), ("&amp;", "&"), ("×", "*"), ("✖", "*"),
    ]:
        text = text.replace(src, dst)
    return normalize_numbers(text)


def normalize_numbers(text: str) -> str:
    """`2 * 10^4` / `10^9` / `2^31 - 1` 这类写法折成十进制数。"""
    def mul(m: re.Match) -> str:
        return str(int(float(m.group(1)) * 10 ** int(m.group(2))))

    def pow2(m: re.Match) -> str:
        return str(2 ** int(m.group(1)) - int(m.group(2)))

    text = re.sub(r"(\d+(?:\.\d+)?)\s*\*\s*10\s*\^\s*(\d+)", mul, text)
    text = re.sub(r"2\s*\^\s*(\d+)\s*-\s*(\d+)", pow2, text)
    text = re.sub(r"(\d+(?:\.\d+)?)\s*\^\s*(\d+)",
                  lambda m: str(int(float(m.group(1))) ** int(m.group(2))), text)
    return text


def to_number(raw: str):
    text = re.sub(r"\s+", "", raw or "")
    m = re.match(r"^(-?\d+(?:\.\d+)?)\^(\d+)$", text)
    if m:
        try:
            return float(m.group(1)) ** int(m.group(2))
        except (OverflowError, ValueError):
            return None
    try:
        return float(text)
    except ValueError:
        return None


def classify(token: str):
    """一条约束的左侧 → (参数名, 种类)；认不出来返回 None。"""
    text = (token or "").strip()
    m = re.match(r"^([A-Za-z_]\w*)\.length$", text)
    if m:
        return m.group(1), "len"
    m = re.match(r"^([A-Za-z_]\w*)\[[^\]]+\]$", text)
    if m:
        return m.group(1), "elem"
    if re.match(r"^[A-Za-z_]\w*$", text):
        return text, "value"
    return None


def parse_constraints(html: str, params: list[dict]) -> list[dict]:
    """从题面 HTML + 参数表抽约束 → [{param, kind, min, max, text}]。"""
    if not html:
        return []
    names = {str(p.get("name") or "") for p in params or []}
    rules: list[dict] = []
    aliases: dict[str, str] = {}

    for raw_line in flatten(html).split("\n"):
        line = re.sub(r"\s+", " ", raw_line).strip()
        if not line:
            continue
        for alias in re.finditer(r"([A-Za-z_]\w*)\s*==\s*([A-Za-z_]\w*\.length)", line):
            aliases[alias.group(1)] = alias.group(2)

        def push(rule: dict) -> None:
            if rule["param"] not in names:
                return
            if rule.get("min") is None and rule.get("max") is None:
                return
            rules.append(rule)

        def resolve(token: str) -> str:
            return aliases.get(token, token)

        consumed: list[tuple[int, int]] = []
        for m in re.finditer(
            NUM + r"\s*<=\s*([A-Za-z_][\w.\[\]]*)\s*<=\s*" + NUM, line
        ):
            consumed.append((m.start(), m.end()))
            lo = to_number(m.group(1))
            hi = to_number(m.group(3))
            info = classify(resolve(m.group(2)))
            if not info or lo is None or hi is None:
                continue
            push({"param": info[0], "kind": info[1], "min": lo, "max": hi, "text": line})

        for m in re.finditer(r"([A-Za-z_][\w.\[\]]*)\s*(<=|<|>=|>)\s*" + NUM, line):
            if any(a <= m.start() < b for a, b in consumed):
                continue
            info = classify(resolve(m.group(1)))
            bound = to_number(m.group(3))
            if not info or bound is None:
                continue
            op = m.group(2)
            rule = {"param": info[0], "kind": info[1], "text": line}
            if op == "<=":
                rule["max"] = bound
            elif op == "<":
                rule["max"] = bound - 1
            elif op == ">=":
                rule["min"] = bound
            else:
                rule["min"] = bound + 1
            push(rule)

        for m in re.finditer(NUM + r"\s*(<=|<|>=|>)\s*([A-Za-z_][\w.\[\]]*)", line):
            if any(a <= m.start() < b for a, b in consumed):
                continue
            info = classify(resolve(m.group(2)))
            bound = to_number(m.group(1))
            if not info or bound is None:
                continue
            op = m.group(3)
            rule = {"param": info[0], "kind": info[1], "text": line}
            if op == "<=":
                rule["min"] = bound
            elif op == "<":
                rule["min"] = bound + 1
            elif op == ">=":
                rule["max"] = bound
            else:
                rule["max"] = bound - 1
            push(rule)

    merged: dict[tuple[str, str], dict] = {}
    for rule in rules:
        key = (rule["param"], rule["kind"])
        prev = merged.get(key)
        if not prev:
            merged[key] = dict(rule)
            continue
        lo = max(
            prev.get("min") if prev.get("min") is not None else float("-inf"),
            rule.get("min") if rule.get("min") is not None else float("-inf"),
        )
        hi = min(
            prev.get("max") if prev.get("max") is not None else float("inf"),
            rule.get("max") if rule.get("max") is not None else float("inf"),
        )
        merged[key] = {
            "param": rule["param"],
            "kind": rule["kind"],
            "min": None if lo == float("-inf") else lo,
            "max": None if hi == float("inf") else hi,
            "text": prev["text"] if len(prev["text"]) >= len(rule["text"]) else rule["text"],
        }
    return list(merged.values())


# ---------------------------------------------------------------------------
# 用例侧：解析 call 的实参，判断是否越界
# ---------------------------------------------------------------------------

def parse_py(text: str):
    """极简 Python 字面量解析；认不出来返回 None。"""
    src = (text or "").strip()
    pos = 0
    n = len(src)

    def skip() -> None:
        nonlocal pos
        while pos < n and src[pos].isspace():
            pos += 1

    def parse_value():
        nonlocal pos
        skip()
        if pos >= n:
            return None
        ch = src[pos]
        if ch == "[":
            pos += 1
            out = []
            skip()
            if pos < n and src[pos] == "]":
                pos += 1
                return out
            while True:
                item = parse_value()
                if item is None:
                    return None
                out.append(item)
                skip()
                if pos < n and src[pos] == ",":
                    pos += 1
                    continue
                if pos < n and src[pos] == "]":
                    pos += 1
                    return out
                return None
        if ch in "\"'":
            quote = ch
            pos += 1
            out = []
            while pos < n and src[pos] != quote:
                if src[pos] == "\\" and pos + 1 < n:
                    pos += 1
                    out.append(src[pos])
                else:
                    out.append(src[pos])
                pos += 1
            if pos >= n or src[pos] != quote:
                return None
            pos += 1
            return "".join(out)
        word = re.match(r"^(True|False|None)", src[pos:])
        if word:
            pos += len(word.group(0))
            return True if word.group(1) == "True" else False if word.group(1) == "False" else None
        num = re.match(r"^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?", src[pos:], re.I)
        if num:
            pos += len(num.group(0))
            try:
                value = float(num.group(0))
            except ValueError:
                return None
            return int(value) if value.is_integer() and "." not in num.group(0) else value
        return None

    value = parse_value()
    skip()
    if value is None or pos != n:
        return None
    return value


def parse_call_args(call: str):
    """把 `nums=[], target=0` 拆成 {name: value}；解析失败返回 None。"""
    call = (call or "").strip()
    close = call.rfind(")")
    if close < 0:
        return None
    depth = 0
    open_at = -1
    for i in range(close, -1, -1):
        ch = call[i]
        if ch == ")":
            depth += 1
        elif ch == "(":
            depth -= 1
            if depth == 0:
                open_at = i
                break
    if open_at < 0:
        return None
    body = call[open_at + 1:close]
    chunks: list[str] = []
    start = 0
    depth = 0
    quote = ""
    i = 0
    while i < len(body):
        ch = body[i]
        if quote:
            if ch == "\\":
                i += 1
            elif ch == quote:
                quote = ""
            i += 1
            continue
        if ch in "\"'":
            quote = ch
        elif ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        elif ch == "," and depth == 0:
            chunks.append(body[start:i])
            start = i + 1
        i += 1
    chunks.append(body[start:])

    args: dict[str, object] = {}
    for chunk in chunks:
        trimmed = chunk.strip()
        if not trimmed:
            continue
        eq = trimmed.find("=")
        if eq <= 0:
            return None
        name = trimmed[:eq].strip()
        value = parse_py(trimmed[eq + 1:])
        if value is None:
            return None
        args[name] = value
    return args


def out_of_constraint_reason(call: str, rules: list[dict]):
    """这条用例是否越出题面约束；越界返回一句人话，没越界返回 None。"""
    if not rules:
        return None
    args = parse_call_args(call)
    if not args:
        return None

    def fmt(rule: dict) -> str:
        parts = []
        if rule.get("min") is not None and rule.get("max") is not None:
            parts.append(f"{rule['min']:g} ~ {rule['max']:g}")
        elif rule.get("min") is not None:
            parts.append(f"≥ {rule['min']:g}")
        elif rule.get("max") is not None:
            parts.append(f"≤ {rule['max']:g}")
        subject = (
            f"{rule['param']}.length" if rule["kind"] == "len"
            else f"{rule['param']}[i]" if rule["kind"] == "elem"
            else rule["param"]
        )
        return f"{subject} {' '.join(parts)}"

    for rule in rules:
        value = args.get(rule["param"])
        if value is None:
            continue
        if rule["kind"] == "len":
            if not isinstance(value, (str, list)):
                continue
            length = len(value)
            if rule.get("min") is not None and length < rule["min"]:
                return f"{fmt(rule)}，这条输入长度是 {length}" + ("（空）" if length == 0 else "")
            if rule.get("max") is not None and length > rule["max"]:
                return f"{fmt(rule)}，这条输入长度是 {length}"
            continue
        if rule["kind"] == "value":
            if not isinstance(value, (int, float)) or isinstance(value, bool):
                continue
            if rule.get("min") is not None and value < rule["min"]:
                return f"{fmt(rule)}，这条输入是 {value}"
            if rule.get("max") is not None and value > rule["max"]:
                return f"{fmt(rule)}，这条输入是 {value}"
            continue
        # elem：只处理一维数字数组
        if not isinstance(value, list):
            continue
        if not all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in value):
            continue
        for item in value:
            if rule.get("min") is not None and item < rule["min"]:
                return f"{fmt(rule)}，数组里有 {item}"
            if rule.get("max") is not None and item > rule["max"]:
                return f"{fmt(rule)}，数组里有 {item}"
    return None


if __name__ == "__main__":
    import json
    import sys
    from pathlib import Path

    sys.stdout.reconfigure(encoding="utf-8")
    root = Path(__file__).resolve().parent.parent
    full = json.loads((root / "data" / "statements_full.json").read_text(encoding="utf-8-sig"))
    edges = json.loads((root / "data" / "edge_cases.json").read_text(encoding="utf-8"))
    total = out = problems_with_rules = 0
    for no, cases in edges.items():
        raw = full.get(no) or {}
        meta = raw.get("metaData")
        if isinstance(meta, str):
            try:
                meta = json.loads(meta)
            except json.JSONDecodeError:
                meta = {}
        html = raw.get("translatedContent") or raw.get("content") or ""
        rules = parse_constraints(html, (meta or {}).get("params") or [])
        if rules:
            problems_with_rules += 1
        for case in cases:
            total += 1
            if out_of_constraint_reason(case.get("call") or "", rules):
                out += 1
    print(json.dumps({"total": total, "out": out, "rate": round(out / max(total, 1), 3),
                      "problemsWithRules": problems_with_rules}, ensure_ascii=False))
