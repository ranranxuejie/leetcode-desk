"""将 LeetCode 题面示例与元数据转换为真实 ACM 标准输入输出格式。"""
from __future__ import annotations

import ast
import json
import re
from typing import Any


def split_top_level(text: str, sep: str = ",") -> list[str]:
    parts: list[str] = []
    cur: list[str] = []
    depth = 0
    quote = ""
    i = 0
    while i < len(text):
        ch = text[i]
        if quote:
            cur.append(ch)
            if ch == "\\" and i + 1 < len(text):
                i += 1
                cur.append(text[i])
            elif ch == quote:
                quote = ""
        else:
            if ch in ('"', "'"):
                quote = ch
                cur.append(ch)
            elif ch in "[({":
                depth += 1
                cur.append(ch)
            elif ch in "])}":
                depth = max(0, depth - 1)
                cur.append(ch)
            elif ch == sep and depth <= 0:
                piece = "".join(cur).strip()
                if piece:
                    parts.append(piece)
                cur = []
                i += 1
                continue
            else:
                cur.append(ch)
        i += 1
    tail = "".join(cur).strip()
    if tail:
        parts.append(tail)
    return parts


def _replace_json_keywords(text: str) -> str:
    """仅替换引号外的 true/false/null 为 Python 字面量，供 ast.literal_eval 兜底。"""
    out: list[str] = []
    quote = ""
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if quote:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                i += 1
                out.append(text[i])
            elif ch == quote:
                quote = ""
            i += 1
            continue
        if ch in ('"', "'"):
            quote = ch
            out.append(ch)
            i += 1
            continue
        matched = False
        for src, dst in (("true", "True"), ("false", "False"), ("null", "None")):
            end = i + len(src)
            if text[i:end] == src:
                prev_ok = i == 0 or not (text[i - 1].isalnum() or text[i - 1] == "_")
                next_ok = end == n or not (text[end].isalnum() or text[end] == "_")
                if prev_ok and next_ok:
                    out.append(dst)
                    i = end
                    matched = True
                    break
        if not matched:
            out.append(ch)
            i += 1
    return "".join(out)
def parse_value(raw: str) -> tuple[bool, Any]:
    s = (raw or "").strip()
    if not s:
        return False, None
    try:
        return True, json.loads(s)
    except Exception:
        pass
    try:
        return True, ast.literal_eval(_replace_json_keywords(s))
    except Exception:
        return False, s


def strip_param_assign(raw: str) -> tuple[str, str]:
    s = raw.strip()
    depth = 0
    quote = ""
    for i, ch in enumerate(s):
        if quote:
            if ch == "\\" and i + 1 < len(s):
                continue
            if ch == quote:
                quote = ""
            continue
        if ch in ('"', "'"):
            quote = ch
        elif ch in "[({":
            depth += 1
        elif ch in "])}":
            depth = max(0, depth - 1)
        elif ch == "=" and depth == 0:
            left = s[:i].strip()
            if re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", left):
                return left, s[i + 1 :].strip()
            break
    return "", s


def _clean_output_raw(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    # 原地修改题输出常写成 "5, nums = [0,1,4,0,3]" -> 提取主返回值或被修改数组
    m = re.match(r"^([^,\n]+),\s*[A-Za-z_][A-Za-z0-9_]*\s*=", s)
    if m:
        return m.group(1).strip()
    return s


def _fmt_scalar(val: Any, typ: str = "") -> str:
    if val is None:
        return "null"
    if isinstance(val, bool):
        return "true" if val else "false"
    if isinstance(val, str):
        return val
    return str(val)


def _is_2d_regular(val: Any) -> bool:
    if not isinstance(val, list) or not val:
        return False
    if not all(isinstance(row, list) for row in val):
        return False
    cols = len(val[0])
    return all(len(row) == cols for row in val)
def _format_stdin_param(val: Any, ptype: str) -> list[str]:
    pt = (ptype or "").lower()
    if not isinstance(val, list):
        return [_fmt_scalar(val, pt)]

    if "treenode" in pt:
        n = len(val)
        if n == 0:
            return ["0"]
        return [str(n), " ".join(_fmt_scalar(x) for x in val)]

    if "listnode[]" in pt or "list<list<" in pt:
        lines = [str(len(val))]
        for row in val:
            if isinstance(row, list):
                if row:
                    lines.append(f"{len(row)} " + " ".join(_fmt_scalar(x) for x in row))
                else:
                    lines.append("0")
            else:
                lines.append(f"1 {_fmt_scalar(row)}")
        return lines

    # 二维数组/矩阵
    if "[][]" in pt or (val and all(isinstance(x, list) for x in val)):
        m = len(val)
        if m == 0:
            return ["0 0"]
        if _is_2d_regular(val) and "string" not in pt and "list<list<" not in pt:
            c = len(val[0])
            lines = [f"{m} {c}"]
            for row in val:
                lines.append(" ".join(_fmt_scalar(x) for x in row))
            return lines
        lines = [str(m)]
        for row in val:
            if isinstance(row, list):
                lines.append((f"{len(row)} " + " ".join(_fmt_scalar(x) for x in row)).strip())
            else:
                lines.append(_fmt_scalar(row))
        return lines

    # 一维字符串数组：逐行输出避免字符串含空格冲突
    if "string" in pt or any(isinstance(x, str) and len(x) != 1 for x in val):
        if "character" not in pt and ("string" in pt or any(isinstance(x, str) for x in val)):
            lines = [str(len(val))]
            for item in val:
                lines.append(_fmt_scalar(item))
            return lines

    # 默认一维数组 / ListNode / 字符数组
    if len(val) == 0:
        return ["0"]
    return [str(len(val)), " ".join(_fmt_scalar(x) for x in val)]


def _format_stdout_val(val: Any, rtype: str) -> tuple[str, bool]:
    rt = (rtype or "").lower()
    if not isinstance(val, list):
        s = _fmt_scalar(val, rt)
        return s, (s == "")

    if len(val) == 0:
        return "", True

    if "[][]" in rt or "list<list<" in rt or any(isinstance(x, list) for x in val):
        rows = []
        for row in val:
            if isinstance(row, list):
                rows.append(" ".join(_fmt_scalar(x) for x in row))
            else:
                rows.append(_fmt_scalar(row))
        return "\n".join(rows), False

    if "string[]" in rt or "list<string>" in rt:
        return "\n".join(_fmt_scalar(x) for x in val), False

    return " ".join(_fmt_scalar(x) for x in val), False
def _describe_param(name: str, ptype: str) -> str:
    pt = (ptype or "").lower()
    label = name or "参数"
    if "treenode" in pt:
        return f"二叉树 {label}：第一行为层序节点总数 n，若 n > 0 则第二行为 n 个空格分隔值（空节点记为 null）"
    if "listnode[]" in pt:
        return f"链表数组 {label}：第一行为链表个数 m，随后 m 行每行先写链表长度 k 再写 k 个空格分隔整数"
    if "listnode" in pt:
        return f"链表 {label}：第一行为节点总数 n，若 n > 0 则第二行为 n 个空格分隔整数"
    if "list<list<" in pt:
        return f"二维数组 {label}：第一行为行数 m，随后 m 行每行先写元素个数 k 再写 k 个空格分隔值"
    if "[][]" in pt:
        return f"二维矩阵 {label}：第一行为行列数 m c，随后 m 行每行 c 个空格分隔元素"
    if "string[]" in pt or "list<string>" in pt:
        return f"字符串数组 {label}：第一行为字符串个数 n，随后 n 行每行一个原始字符串"
    if pt.endswith("[]") or pt.startswith("list<"):
        return f"一维数组 {label}：第一行为数组长度 n，若 n > 0 则第二行为 n 个空格分隔元素"
    if "string" in pt or "character" in pt:
        return f"字符串 {label}：占一行（原始文本，不含外层引号）"
    if "boolean" in pt:
        return f"布尔值 {label}：占一行（true 或 false）"
    return f"标量 {label}：占一行（单个数值）"


def _describe_output(rtype: str) -> str:
    rt = (rtype or "").lower()
    if not rt or rt == "void":
        return "按真实题目要求将结果逐行或空格分隔打印到标准输出。"
    if "treenode" in rt:
        return "单行输出处理后二叉树的层序序列，节点之间以单个空格分隔（空节点记为 null）。"
    if "listnode" in rt:
        return "单行输出处理后链表各节点值，数字之间以单个空格分隔（空链表输出空行）。"
    if "[][]" in rt or "list<list<" in rt:
        return "逐行输出二维结果，每行内多个元素之间以单个空格分隔；空结果输出空行。"
    if "string[]" in rt or "list<string>" in rt:
        return "逐行输出每个结果字符串（不带外层引号）；空列表输出空行。"
    if rt.endswith("[]") or rt.startswith("list<"):
        return "单行输出所有结果元素，元素之间以单个空格分隔；空数组输出空行。"
    if "boolean" in rt:
        return "单行输出 true 或 false。"
    if "string" in rt or "character" in rt:
        return "单行输出最终字符串（不含外层引号）。"
    return "单行输出最终结果数值。"


def _fmt_design_arg(arg: Any) -> str:
    if isinstance(arg, (list, dict)):
        return json.dumps(arg, ensure_ascii=False, separators=(",", ":"))
    return _fmt_scalar(arg)


def _try_design_stdin_stdout(raw_in: str, raw_out: str) -> tuple[str, str, bool] | None:
    s = (raw_in or "").strip()
    if "\n" in s:
        lines = [line.strip() for line in s.splitlines() if line.strip()]
        if len(lines) < 2:
            return None
        ok1, ops = parse_value(lines[0])
        ok2, args = parse_value(lines[1])
    else:
        m = re.match(r"(\[[^\]]*\])\s+(\[.*\])\s*$", s)
        if not m:
            return None
        ok1, ops = parse_value(m.group(1))
        ok2, args = parse_value(m.group(2))
    if not (ok1 and ok2 and isinstance(ops, list) and isinstance(args, list)):
        return None
    if not ops or not all(isinstance(x, str) for x in ops) or len(ops) != len(args):
        return None
    in_lines = [str(len(ops))]
    for op, arg_list in zip(ops, args):
        if isinstance(arg_list, list) and arg_list:
            in_lines.append(f"{op} " + " ".join(_fmt_design_arg(a) for a in arg_list))
        else:
            in_lines.append(str(op))
    stdout = ""
    expect_empty = False
    clean_out = _clean_output_raw(raw_out)
    if clean_out:
        ok_o, out_val = parse_value(clean_out)
        if ok_o and isinstance(out_val, list):
            stdout = "\n".join(_fmt_design_arg(x) for x in out_val)
            expect_empty = stdout == ""
        else:
            stdout = clean_out
    return "\n".join(in_lines), stdout, expect_empty
def _convert_regular_case(
    raw_in: str,
    raw_out: str,
    param_defs: list[dict[str, str]],
    rtype: str,
) -> tuple[str, str, bool]:
    parts = split_top_level((raw_in or "").strip(), ",")
    in_lines: list[str] = []
    for idx, piece in enumerate(parts):
        _, val_text = strip_param_assign(piece)
        ptype = param_defs[idx]["type"] if idx < len(param_defs) else ""
        ok, val = parse_value(val_text)
        if ok:
            in_lines.extend(_format_stdin_param(val, ptype))
        elif val_text:
            in_lines.append(val_text)

    stdout = ""
    expect_empty = False
    clean_out = _clean_output_raw(raw_out)
    if clean_out:
        ok_out, val_out = parse_value(clean_out)
        if ok_out:
            stdout, expect_empty = _format_stdout_val(val_out, rtype)
        else:
            stdout = clean_out
    return "\n".join(in_lines), stdout, expect_empty


def build_acm_bundle(detail: dict) -> dict | None:
    meta = detail.get("metaData") or {}
    is_design = bool(meta.get("classname") and not meta.get("name"))
    meta_params = meta.get("params") or []
    param_defs = [
        {"name": str(p.get("name") or ""), "type": str(p.get("type") or "")}
        for p in meta_params
        if p.get("name")
    ]
    if not param_defs and detail.get("params"):
        param_defs = [{"name": str(name), "type": ""} for name in detail["params"]]

    rtype = str((meta.get("return") or {}).get("type") or "")
    out_meta = meta.get("output") or {}
    if rtype.lower() == "void" and out_meta.get("paramindex") is not None:
        pidx = out_meta["paramindex"]
        if isinstance(pidx, int) and 0 <= pidx < len(param_defs):
            rtype = param_defs[pidx]["type"]

    examples = detail.get("examples") or []
    sample_tc = (detail.get("sampleTestCase") or "").strip()

    if is_design:
        input_spec = [
            "第一行为操作指令总条数 q",
            "随后 q 行每行一条指令：操作名 与 空格分隔的参数（无参数则只写操作名）",
        ]
        output_spec = "按指令顺序每行输出一个返回值（无返回值用 null 表示）。"
        cases: list[dict[str, Any]] = []
        for ex in examples:
            converted = _try_design_stdin_stdout(
                ex.get("callArgs") or ex.get("input") or "",
                ex.get("output") or "",
            )
            if converted:
                stdin_s, stdout_s, exp_empty = converted
                cases.append(
                    {
                        "stdin": stdin_s,
                        "stdout": stdout_s,
                        "explain": ex.get("explain") or "",
                        "expectEmpty": exp_empty,
                    }
                )
        if not cases and sample_tc:
            converted = _try_design_stdin_stdout(sample_tc, "")
            if converted:
                stdin_s, stdout_s, exp_empty = converted
                cases.append({"stdin": stdin_s, "stdout": stdout_s, "explain": "", "expectEmpty": exp_empty})
        if not cases:
            return None
        return {"inputSpec": input_spec, "outputSpec": output_spec, "cases": cases}

    input_spec = [_describe_param(p["name"], p["type"]) for p in param_defs] or [
        "按题目示例从标准输入 sys.stdin 逐行读取参数。"
    ]
    output_spec = _describe_output(rtype)
    cases = []
    for ex in examples:
        raw_in = (ex.get("callArgs") or ex.get("input") or "").strip()
        raw_out = (ex.get("output") or "").strip()
        stdin_s, stdout_s, exp_empty = _convert_regular_case(raw_in, raw_out, param_defs, rtype)
        if stdin_s or stdout_s:
            cases.append(
                {
                    "stdin": stdin_s,
                    "stdout": stdout_s,
                    "explain": ex.get("explain") or "",
                    "expectEmpty": exp_empty,
                }
            )
    if not cases and sample_tc:
        sample_lines = [line.strip() for line in sample_tc.splitlines() if line.strip()]
        in_lines: list[str] = []
        for idx, line in enumerate(sample_lines):
            ptype = param_defs[idx]["type"] if idx < len(param_defs) else ""
            ok, val = parse_value(line)
            if ok:
                in_lines.extend(_format_stdin_param(val, ptype))
            else:
                in_lines.append(line)
        if in_lines:
            cases.append({"stdin": "\n".join(in_lines), "stdout": "", "explain": "", "expectEmpty": False})
    if not cases:
        return None
    return {"inputSpec": input_spec, "outputSpec": output_spec, "cases": cases}
