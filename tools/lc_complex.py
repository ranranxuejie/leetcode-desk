#!/usr/bin/env python3
"""给每道题再生成几条「复杂但合法」的用例。

原来的 gen_edge_cases.py 只造边界（空数组 / 单元素 / 全相同 / 极值），
题量够但区分度不够：很多题的空数组、单元素都能被特判蒙对。
这里按官方示例推断「输入长什么样」（有序？互不相同？0/1 矩阵？二叉搜索树？），
再按 metaData 的类型造 10~20 个元素的正常输入。

设计要点：
- 确定性：题号当随机种子，每次生成结果一致；
- 合法：先用 lc_constraints.parse_constraints 把题面里的数值约束解析出来，
  长度 / 元素 / 标量越界的一律不要；题目没有约束时按示例的取值范围来；
- 结构：有序数组、排列、去重、0/1 矩阵、区间、BST、完全二叉树……
  这些「题面约束里写不下、但示例能看出来」的形状都从示例里推断；
- 失败就丢：最终能不能留由参考解跑不跑得动决定（gen_ref_solutions 负责）。

对外只有 build_complex_cases(no, meta, raw, rules) -> list[dict]。
"""
from __future__ import annotations

import ast
import math
import random
import re
import string
import zlib
from collections import Counter

MAX_COMPLEX = 4
SIZE_A = 10
SIZE_B = 20


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------

def _seed(no: str) -> int:
    text = str(no)
    base = int(text) if text.isdigit() else zlib.crc32(text.encode("utf-8"))
    return (base * 1000003 + 9176) & 0x7FFFFFFF


def _py(value) -> str:
    """紧凑的 Python 字面量（None/True/False 用 Python 写法）。"""
    if value is None:
        return "None"
    if value is True:
        return "True"
    if value is False:
        return "False"
    if isinstance(value, str):
        return repr(value)
    if isinstance(value, list):
        return "[" + ", ".join(_py(v) for v in value) + "]"
    if isinstance(value, tuple):
        return "(" + ", ".join(_py(v) for v in value) + ")"
    return repr(value)


def _norm_type(raw: str) -> str:
    text = re.sub(r"\s+", "", raw or "")
    for _ in range(3):
        m = re.match(r"^Optional\[(.+)\]$", text, re.I)
        if not m:
            break
        text = m.group(1)
    return text


def _rule_of(rules: list[dict], name: str, kind: str):
    for rule in rules:
        if rule.get("param") == name and rule.get("kind") == kind:
            return rule
    return None


def _bounds(rule):
    if not rule:
        return None, None
    return rule.get("min"), rule.get("max")


def _example_args(meta: dict, raw: dict) -> list[dict]:
    """官方示例的实参 → [{param: value}]；解析不了就返回 []。"""
    try:
        import gen_ref_solutions as G
    except Exception:  # pragma: no cover - 依赖缺失时不影响边界用例
        return []
    html = (raw or {}).get("translatedContent") or (raw or {}).get("content") or ""
    if not html:
        return []
    try:
        examples = G.extract_examples(html)
    except Exception:
        return []
    names = [str(p.get("name") or "") for p in (meta.get("params") or [])]
    out: list[dict] = []
    for ex in examples:
        args_text = (ex.get("callArgs") or "").strip()
        if not args_text:
            continue
        try:
            node = ast.parse(f"f({args_text})", mode="eval").body
        except SyntaxError:
            continue
        if not isinstance(node, ast.Call):
            continue
        ok = True
        kw_pairs: list[tuple[str, object]] = []
        for kw in node.keywords:
            if kw.arg is None:
                ok = False
                break
            try:
                kw_pairs.append((kw.arg, ast.literal_eval(kw.value)))
            except Exception:
                ok = False
                break
        values: dict = {}
        if ok and kw_pairs:
            # 示例里的形参名有时和 metaData 不一致（red_edges vs redEdges）：
            # 按位置对齐到 metaData 的形参名，否则示例推断全部失效。
            if all(name in names for name, _ in kw_pairs) and len(kw_pairs) == len(names):
                values = dict(kw_pairs)
            elif len(kw_pairs) == len(names):
                values = {names[i]: value for i, (_, value) in enumerate(kw_pairs)}
            else:
                values = dict(kw_pairs)
        if ok and node.args and len(node.args) == len(names):
            for name, arg in zip(names, node.args):
                try:
                    values[name] = ast.literal_eval(arg)
                except Exception:
                    ok = False
                    break
        if ok and values:
            out.append(values)
    return out


def _text_of(raw: dict) -> str:
    html = (raw or {}).get("translatedContent") or (raw or {}).get("content") or ""
    text = re.sub(r"<[^>]+>", " ", html)
    return text.lower()


# ---------------------------------------------------------------------------
# 数组形状推断
# ---------------------------------------------------------------------------

def _array_flags(arrays: list[list], text: str) -> set[str]:
    flags: set[str] = set()
    arrays = [a for a in arrays if isinstance(a, list)]
    if not arrays:
        return flags
    numeric = all(all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in a) for a in arrays)
    if not numeric:
        return flags
    if all(list(a) == sorted(a) for a in arrays) and any(len(a) > 1 for a in arrays):
        flags.add("sorted")
    if all(len(set(a)) == len(a) for a in arrays):
        flags.add("distinct")
    if all(sorted(a) == list(range(1, len(a) + 1)) for a in arrays) and any(len(a) > 1 for a in arrays):
        flags.add("perm1")
    if all(sorted(a) == list(range(len(a))) for a in arrays) and any(len(a) > 1 for a in arrays):
        flags.add("perm0")
    if all(set(a) <= {0, 1} for a in arrays) and any(len(a) > 1 for a in arrays):
        flags.add("binary")
    if all(all(x > 0 for x in a) for a in arrays) and any(a for a in arrays):
        flags.add("positive")
    if all(all(x >= 0 for x in a) for a in arrays):
        flags.add("nonneg")
    if all(all(0 <= x < len(a) for x in a) and any(0 in a for a in arrays) for a in arrays):
        flags.add("index")
    # 题面关键词兜底（示例太短看不出有序/去重时）
    if ("升序" in text or "非递减" in text or "递增" in text or "sorted" in text) and "递减" not in text:
        flags.add("sorted")
    if "互不相同" in text or "distinct" in text or "unique" in text:
        flags.add("distinct")
    if "严格递增" in text or "strictly increasing" in text:
        flags.add("distinct")
    if "回文" in text or "palindrome" in text:
        flags.add("palindrome")
    return flags


def _value_range(examples_values: list, elem_rule, flags: set[str]):
    """示例 + 约束 → 生成用的取值区间。"""
    rule_lo, rule_hi = _bounds(elem_rule)
    flat = [x for a in examples_values if isinstance(a, list) for x in a
            if isinstance(x, (int, float)) and not isinstance(x, bool)]
    ex_lo = min(flat) if flat else None
    ex_hi = max(flat) if flat else None
    # 示例取值范围「温和」时优先用它；示例本身就是 ±10^9 附近的题
    # （如 singleNumber 的示例）不能照抄，否则会被前端当 extreme 清空期望。
    use_ex = (
        ex_lo is not None
        and ex_hi is not None
        and ex_hi - ex_lo <= 60
        and -100000 <= ex_lo
        and ex_hi <= 100000
    )
    if use_ex:
        lo = ex_lo if rule_lo is None else max(rule_lo, ex_lo)
        hi = ex_hi if rule_hi is None else min(rule_hi, ex_hi)
    else:
        lo = rule_lo if rule_lo is not None else 0
        hi = rule_hi if rule_hi is not None else 20
    if hi < lo:
        hi = lo
    # 数值区间太宽时只取一小段：优先取靠近 0 的窗口，其次从 lo 往后取 20 个
    if hi - lo > 60:
        if lo <= 20 and hi >= -20:
            lo = max(lo, -20)
            hi = min(hi, 20)
        else:
            hi = lo + 20
    if "binary" in flags:
        lo, hi = 0, 1
    elif "positive" in flags and lo < 1:
        lo = 1
    if hi < lo:
        hi = lo
    return int(lo), int(hi)


def _gen_int_array(n: int, rng: random.Random, flags: set[str], lo: int, hi: int) -> list[int]:
    if "perm1" in flags:
        values = list(range(1, n + 1))
        rng.shuffle(values)
        return values
    if "perm0" in flags:
        values = list(range(n))
        rng.shuffle(values)
        return values
    if "binary" in flags:
        return [rng.randint(0, 1) for _ in range(n)]
    if "index" in flags:
        return [rng.randint(0, max(n - 1, 0)) for _ in range(n)]
    distinct = "distinct" in flags or "sorted" in flags and "strict" in flags
    span = hi - lo + 1
    if distinct:
        if span < n:
            hi = lo + n - 1
            span = n
        values = rng.sample(range(lo, hi + 1), n)
        if "sorted" in flags:
            values.sort()
        return values
    values = [rng.randint(lo, hi) for _ in range(n)]
    if "sorted" in flags:
        values.sort()
    return values


# ---------------------------------------------------------------------------
# 字符串
# ---------------------------------------------------------------------------

def _alphabet(strings: list[str], text: str) -> str:
    chars = "".join(s for s in strings if isinstance(s, str))
    if not chars:
        return string.ascii_lowercase
    pool = set(chars)
    if pool <= set("01"):
        return "01"
    if pool <= set(string.digits):
        return "".join(sorted(pool))
    if pool <= set(string.ascii_lowercase):
        # 题面明说「小写英文字母」时才敢放开到 26 个；否则只敢用示例里出现过的字符
        # （罗马数字、特定字母表这类题放开就会造出非法字符）。
        if "小写" in text or "lowercase" in text:
            return string.ascii_lowercase
        return "".join(sorted(pool))
    if pool <= set(string.ascii_uppercase):
        if "大写" in text or "uppercase" in text:
            return string.ascii_uppercase
        return "".join(sorted(pool))
    if pool <= set(string.ascii_letters):
        return string.ascii_letters
    if pool <= set("()[]{}"):
        return "".join(sorted(pool))
    if pool <= set("0123456789.-+eE"):
        return "0123456789.-+eE"
    return "".join(sorted(pool))


def _gen_string(n: int, rng: random.Random, alphabet: str, variant: int) -> str:
    if not alphabet:
        alphabet = "a"
    if variant % 3 == 1 and len(alphabet) > 1:
        # 周期性重复，方便抓「只看了前半段」的错解
        return "".join(alphabet[i % len(alphabet)] for i in range(n))
    return "".join(rng.choice(alphabet) for _ in range(n))


def _gen_one_string_like(flat: list[str], rng: random.Random, alphabet: str, variant: int) -> str:
    """按示例的「形状」造一个字符串。

    两类常见固定格式：
    - 所有示例等长：逐位看字符类别（数字 / 大写 / 小写 / 其它），按位生成
      （如 2678 的 details：前 4 位数字 + 性别字母 + 年龄数字）；
    - 不等长但都有一个唯一的分隔符（如 `247+38` 的 `+`）：保留一个分隔符，
      两边生成数字。
    """
    flat = [s for s in flat if isinstance(s, str)]
    if not flat:
        return _gen_string(6, rng, alphabet, variant)
    lengths = {len(s) for s in flat}
    if len(lengths) == 1 and 0 < next(iter(lengths)) <= 64:
        length = next(iter(lengths))
        pools: list[str] = []
        for i in range(length):
            chars = [s[i] for s in flat]
            if all(c.isdigit() for c in chars):
                pool = string.digits
            elif all(c.isupper() for c in chars):
                pool = "".join(sorted(set(chars))) or string.ascii_uppercase
            elif all(c.islower() for c in chars):
                pool = "".join(sorted(set(chars))) or string.ascii_lowercase
            else:
                pool = "".join(sorted(set(chars))) or alphabet
            pools.append(pool)
        return "".join(rng.choice(pool) for pool in pools)
    # 唯一分隔符（+ / = / , 之类）
    common = set(flat[0])
    for s in flat[1:]:
        common &= set(s)
    separators = [c for c in sorted(common) if not c.isalnum() and all(s.count(c) == 1 for s in flat)]
    if separators:
        sep = separators[0]
        digits = "".join(sorted({c for s in flat for c in s if c.isdigit()})) or string.digits
        left_len = max(1, min(8, rng.randint(2, 5)))
        right_len = max(1, min(8, rng.randint(2, 5)))
        return (
            "".join(rng.choice(digits) for _ in range(left_len))
            + sep
            + "".join(rng.choice(digits) for _ in range(right_len))
        )
    return _gen_string(6, rng, alphabet, variant)


# ---------------------------------------------------------------------------
# 树 / 链表
# ---------------------------------------------------------------------------

class _TNode:
    __slots__ = ("val", "left", "right")

    def __init__(self, val):
        self.val = val
        self.left = None
        self.right = None


class _LNode:
    __slots__ = ("val", "next")

    def __init__(self, val, nxt=None):
        self.val = val
        self.next = nxt


def _serialize_tree(root) -> list:
    if root is None:
        return []
    values: list = []
    queue = [root]
    while queue:
        node = queue.pop(0)
        if node is None:
            values.append(None)
            continue
        values.append(node.val)
        queue.append(node.left)
        queue.append(node.right)
    while values and values[-1] is None:
        values.pop()
    return values


def _build_balanced(values: list, lo: int = 0, hi: int | None = None):
    if hi is None:
        hi = len(values) - 1
    if lo > hi:
        return None
    mid = (lo + hi) // 2
    node = _TNode(values[mid])
    node.left = _build_balanced(values, lo, mid - 1)
    node.right = _build_balanced(values, mid + 1, hi)
    return node


def _build_random(values: list, rng: random.Random):
    nodes = [_TNode(values[0])]
    for value in values[1:]:
        while True:
            parent = rng.choice(nodes)
            side = rng.choice(("left", "right"))
            if getattr(parent, side) is None:
                child = _TNode(value)
                setattr(parent, side, child)
                nodes.append(child)
                break
    return nodes[0]


def _tree_height(root) -> int:
    if root is None:
        return 0
    return 1 + max(_tree_height(root.left), _tree_height(root.right))


def _tree_values(root) -> list[int]:
    out: list[int] = []
    stack = [root] if root is not None else []
    while stack:
        node = stack.pop()
        out.append(node.val)
        if node.left is not None:
            stack.append(node.left)
        if node.right is not None:
            stack.append(node.right)
    return out


# ---------------------------------------------------------------------------
# 主逻辑
# ---------------------------------------------------------------------------

class _Builder:
    def __init__(self, no: str, meta: dict, raw: dict, rules: list[dict], examples: list[dict]):
        self.no = str(no)
        self.meta = meta
        self.raw = raw
        self.rules = rules
        self.examples = examples
        self.text = _text_of(raw)
        self.params = meta.get("params") or []
        self.names = [str(p.get("name") or "") for p in self.params]
        self.types = {str(p.get("name") or ""): _norm_type(str(p.get("type") or ""))
                      for p in self.params}
        self.rng = random.Random(_seed(no))

    # -- 每个形参的示例取值
    def ex_values(self, name: str) -> list:
        return [ex[name] for ex in self.examples if name in ex]

    def _len_rule(self, name: str):
        return _rule_of(self.rules, name, "len")

    def target_len(self, name: str, desired: int) -> int | None:
        rule = self._len_rule(name)
        lo, hi = _bounds(rule)
        if lo is None:
            lo = 1
        if hi is None:
            hi = 10 ** 9
        if hi < lo:
            return None
        if hi < 2:
            return None
        return int(max(lo, min(hi, desired)))

    def gen(self, name: str, desired_len: int, variant: int):
        t = self.types.get(name, "")
        ex = self.ex_values(name)
        rng = self.rng
        if t in ("integer", "long"):
            return self._gen_int(name, ex, variant)
        if t == "double":
            return self._gen_double(name, ex)
        if t == "boolean":
            return rng.choice([True, False])
        if t == "string":
            n = self.target_len(name, desired_len)
            if n is None:
                return None
            ex_strings = [x for x in ex if isinstance(x, str)]
            alphabet = _alphabet(ex_strings, self.text)
            # 示例里都有同一个唯一分隔符（247+38 / x+5=10）时，按分隔符结构造
            if ex_strings:
                common = set(ex_strings[0])
                for s in ex_strings[1:]:
                    common &= set(s)
                if any(not c.isalnum() and all(s.count(c) == 1 for s in ex_strings)
                       for c in common):
                    return _gen_one_string_like(ex_strings, rng, alphabet, variant)
            return _gen_string(n, rng, alphabet, variant)
        if t == "character":
            alphabet = _alphabet([x for x in ex if isinstance(x, str)], self.text)
            return rng.choice(alphabet)
        if t in ("integer[]", "list<integer>", "long[]"):
            return self._gen_int_array(name, desired_len, variant)
        if t == "string[]" or t == "list<string>":
            return self._gen_string_array(name, desired_len, variant)
        if t == "character[]":
            n = self.target_len(name, desired_len)
            if n is None:
                return None
            alphabet = _alphabet([x for x in ex if isinstance(x, str)], self.text)
            return [rng.choice(alphabet) for _ in range(n)]
        if t in ("integer[][]", "list<list<integer>>", "long[][]"):
            return self._gen_int_matrix(name, variant)
        if t in ("string[][]", "list<list<string>>"):
            return self._gen_string_matrix(name)
        if t == "character[][]":
            return self._gen_char_matrix(name)
        if t == "double[]":
            return self._gen_double_array(name, desired_len)
        if t == "boolean[]" or t == "list<boolean>":
            n = self.target_len(name, desired_len)
            if n is None:
                return None
            return [rng.choice([True, False]) for _ in range(n)]
        if t == "TreeNode":
            return self._gen_tree(name, desired_len, variant)
        if t == "ListNode":
            return self._gen_list(name, desired_len, variant)
        if t == "NaryNode":
            return self._gen_nary(name, desired_len)
        if t == "ListNode[]":
            n = self.target_len(name, max(2, min(desired_len, 6)))
            if n is None:
                return None
            return [self._gen_list(name, max(2, desired_len // 3), variant + i) for i in range(n)]
        if t == "list<TreeNode>":
            n = self.target_len(name, max(2, min(desired_len, 6)))
            if n is None:
                return None
            return [self._gen_tree(name, max(2, desired_len // 3), variant + i) for i in range(n)]
        return None

    def _gen_int(self, name: str, ex: list, variant: int):
        rule = _rule_of(self.rules, name, "value")
        lo, hi = _bounds(rule)
        ex_nums = [x for x in ex if isinstance(x, (int, float)) and not isinstance(x, bool)]
        ex_nums = [x for x in ex_nums if abs(x) <= 100000]
        if lo is None and ex_nums:
            lo = min(ex_nums)
        if hi is None and ex_nums:
            hi = max(ex_nums)
        if lo is None:
            lo = 0
        if hi is None:
            hi = 20
        if ex_nums:
            # 标量优先用示例出现过的范围（n=3 的括号生成，造 n=8 会指数爆炸）。
            lo = max(lo, min(ex_nums))
            hi = min(hi, max(ex_nums))
        if hi < lo:
            hi = lo
        if hi - lo > 60:
            if lo <= 20 and hi >= -20:
                lo = max(lo, -20)
                hi = min(hi, 20)
            else:
                hi = lo + 20
        if isinstance(lo, float):
            lo = math.ceil(lo)
        if isinstance(hi, float):
            hi = math.floor(hi)
        if hi < lo:
            return int(lo)
        if ex_nums and self.rng.random() < 0.35:
            value = self.rng.choice(ex_nums)
            if lo <= value <= hi:
                return int(value)
        return self.rng.randint(int(lo), int(hi))

    def _gen_double(self, name: str, ex: list):
        rule = _rule_of(self.rules, name, "value")
        lo, hi = _bounds(rule)
        ex_nums = [x for x in ex if isinstance(x, (int, float)) and not isinstance(x, bool)]
        if lo is None:
            lo = min(ex_nums) if ex_nums else -5.0
        if hi is None:
            hi = max(ex_nums) if ex_nums else 5.0
        if hi - lo > 40:
            hi = lo + 10
        value = round(self.rng.uniform(float(lo), float(hi)), 4)
        return value

    def _gen_double_array(self, name: str, desired_len: int):
        n = self.target_len(name, desired_len)
        if n is None:
            return None
        rule = _rule_of(self.rules, name, "elem")
        lo, hi = _bounds(rule)
        if lo is None:
            lo = -5.0
        if hi is None:
            hi = 5.0
        if hi - lo > 40:
            hi = lo + 10
        return [round(self.rng.uniform(float(lo), float(hi)), 4) for _ in range(n)]

    def _gen_int_array(self, name: str, desired_len: int, variant: int):
        n = self.target_len(name, desired_len)
        if n is None:
            return None
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        # 坐标 / 点击位置这类「定长小数组」：示例里长度总是 2~3，不能放大成 20 个
        # （click=[3,0] 拆成 10 个数，参考解会 `r, c = click` 直接报错）。
        coord_names = {
            "click", "position", "pos", "start", "end", "target", "source",
            "destination", "startpos", "endpos", "home", "location", "point",
            "coordinates", "corner", "cell", "entry", "exit", "startpoint",
            "endpoint", "sourcepos", "targetpos", "offset", "direction", "dir",
            "pair", "index", "indices", "point1", "point2",
        }
        ex_lengths = {len(a) for a in ex}
        low = name.lower()
        if (
            len(ex_lengths) == 1
            and 0 < next(iter(ex_lengths)) <= 3
            and (low in coord_names or low.endswith("pos") or "point" in low or "coord" in low)
        ):
            n = next(iter(ex_lengths))
        flags = _array_flags(ex, self.text)
        elem_rule = _rule_of(self.rules, name, "elem")
        lo, hi = _value_range(ex, elem_rule, flags)
        return _gen_int_array(n, self.rng, flags, lo, hi)

    def _gen_string_array(self, name: str, desired_len: int, variant: int):
        n = self.target_len(name, desired_len)
        if n is None:
            return None
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        flat = [s for a in ex for s in a if isinstance(s, str)]
        alphabet = _alphabet(flat, self.text)
        lengths = [len(s) for s in flat if isinstance(s, str)]
        distinct = bool(flat) and all(len(set(a)) == len(a) for a in ex)
        sorted_flag = bool(flat) and all(list(a) == sorted(a) for a in ex)
        values: list[str] = []
        seen: set[str] = set()
        for _ in range(n):
            for _try in range(30):
                word = _gen_one_string_like(flat, self.rng, alphabet, variant + _try)
                if not distinct or word not in seen:
                    break
            seen.add(word)
            values.append(word)
        if sorted_flag:
            values.sort()
        return values

    def _matrix_shape(self, name: str):
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        ex = [m for m in ex if m and isinstance(m[0], list)]
        rows = cols = None
        if ex:
            rows = max(len(m) for m in ex)
            cols = max(len(m[0]) for m in ex)
        return ex, rows, cols

    def _gen_int_matrix(self, name: str, variant: int):
        ex, ex_rows, ex_cols = self._matrix_shape(name)
        low = name.lower()
        # 邻接表（graph=[[1,2],[3],[3],[]]）是 ragged 的，不能当矩形矩阵造
        ragged = bool(ex) and any(len(row) != len(m[0]) for m in ex for row in m)
        if ragged and ("graph" in low or "adj" in low):
            return self._gen_adjacency(name, variant)
        grid_like = any(
            key in low
            for key in (
                "grid", "board", "image", "matrix", "maze", "heights", "rooms",
                "land", "picture", "floor", "seat", "garden", "mat",
            )
        )
        edge_like = "edge" in low or low in ("edges", "connections", "pairs", "flights")
        flags = set()
        if ex:
            if all(all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in row)
                   for m in ex for row in m):
                if all(set(row) <= {0, 1} for m in ex for row in m):
                    flags.add("binary")
                if all(len(row) == 2 and row[0] <= row[1] for m in ex for row in m):
                    flags.add("interval")
                if grid_like and all(len(m) == len(m[0]) for m in ex):
                    flags.add("square")
                if all(all(list(row) == sorted(row) for row in m) for m in ex):
                    flags.add("rowsorted")
                if all(m == sorted(m) for m in ex):
                    flags.add("sorted")
        if "interval" in flags or (edge_like and (ex_cols or 2) == 2):
            rows = self.target_len(name, SIZE_A if variant % 2 == 0 else SIZE_B)
            if rows is None:
                return None
            flags.add("interval")
            if edge_like:
                return self._gen_edges(name, rows, variant)
            return self._gen_intervals(name, rows, variant)
        # 尺寸：
        # - grid/board 这类方阵：按示例尺寸（sudoku 9x9 要保持 9x9），小方阵放大到 4~5；
        # - 其它「每行 2~3 列」的矩阵（points / factory / edges）：列数固定，行数放大；
        # - 其余保持示例尺寸（上限 6）。
        if grid_like and ex_rows is not None and ex_cols is not None:
            if ex_rows == ex_cols:
                size = ex_rows if ex_rows > 5 else self.rng.choice([4, 5])
                rows = cols = size
            else:
                rows = ex_rows if ex_rows > 3 else self.rng.choice([4, 5])
                cols = ex_cols if ex_cols > 3 else self.rng.choice([4, 5])
        elif ex_rows is not None and ex_cols is not None and ex_cols <= 3:
            cols = ex_cols
            rows = self.target_len(name, SIZE_A if variant % 2 == 0 else SIZE_B) or ex_rows
        elif ex_rows is not None:
            rows = min(ex_rows, 6)
            cols = min(ex_cols or 4, 6)
        else:
            rows = cols = 4
        # 标量约束 n == grid.length / m == grid[0].length 交给 _scalar_ties 处理
        elem_rule = _rule_of(self.rules, name, "elem")
        lo, hi = _value_range([x for m in ex for x in m], elem_rule, flags)
        matrix = []
        for _ in range(rows):
            row = [self.rng.randint(lo, hi) for _ in range(cols)]
            if "rowsorted" in flags:
                row.sort()
            matrix.append(row)
        if "sorted" in flags:
            matrix.sort()
        return matrix

    def _gen_adjacency(self, name: str, variant: int):
        """有向无环图的邻接表（只连 i -> j, i < j），保证不会造出环把递归解跑爆。"""
        n = self.rng.choice([8, 10, 12])
        adj: list[list[int]] = []
        for i in range(n):
            neighbors = [j for j in range(i + 1, n) if self.rng.random() < 0.22]
            adj.append(neighbors)
        return adj

    def _gen_intervals(self, name: str, rows: int, variant: int):
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        flat = [v for m in ex for row in m for v in row if isinstance(v, (int, float))]
        moderate = [v for v in flat if abs(v) <= 100000]
        flat = moderate or []
        lo = min(flat) if flat else 0
        hi = max(flat) if flat else 20
        if hi - lo > 60:
            if lo <= 20 and hi >= -20:
                lo, hi = max(lo, -20), min(hi, 20)
            else:
                hi = lo + 20
        values = []
        for _ in range(rows):
            a = self.rng.randint(int(lo), int(hi))
            b = self.rng.randint(int(lo), int(hi))
            values.append([min(a, b), max(a, b)])
        if ex and all(m == sorted(m) for m in ex):
            values.sort()
        return values

    def _gen_edges(self, name: str, rows: int, variant: int):
        # 顶点编号从示例里推：edges 的值通常 0..n-1 或 1..n
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        flat = [v for m in ex for row in m for v in row if isinstance(v, (int, float))]
        flat = [v for v in flat if abs(v) <= 100000]
        if flat:
            lo, hi = int(min(flat)), int(max(flat))
        else:
            lo, hi = 1, rows
        if hi <= lo:
            hi = lo + rows
        hi = max(hi, lo + 2)
        if hi - lo > 30:
            hi = lo + 15
        pairs = set()
        out = []
        guard = 0
        while len(out) < rows and guard < rows * 20:
            guard += 1
            a = self.rng.randint(lo, hi)
            b = self.rng.randint(lo, hi)
            if a == b:
                continue
            if a > b:
                a, b = b, a
            if (a, b) in pairs:
                continue
            pairs.add((a, b))
            out.append([a, b])
        return out

    def _gen_string_matrix(self, name: str):
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        flat = [s for m in ex for row in m for s in row if isinstance(s, str)]
        alphabet = _alphabet(flat, self.text)
        rows = self.rng.choice([4, 5])
        cols = self.rng.choice([4, 5])
        return [[_gen_string(self.rng.choice([1, 2]), self.rng, alphabet, i + j)
                 for j in range(cols)] for i in range(rows)]

    def _gen_char_matrix(self, name: str):
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        ex = [m for m in ex if m and isinstance(m[0], list)]
        flat = [s for m in ex for row in m for s in row if isinstance(s, str)]
        alphabet = _alphabet(flat, self.text)
        if ex:
            ex_rows = max(len(m) for m in ex)
            ex_cols = max(len(m[0]) for m in ex)
            rows = ex_rows if ex_rows >= 4 else self.rng.choice([4, 5])
            cols = ex_cols if ex_cols >= 4 else self.rng.choice([4, 5])
            rows = min(rows, 9)
            cols = min(cols, 9)
        else:
            rows = self.rng.choice([4, 5])
            cols = self.rng.choice([4, 5])
        return [[self.rng.choice(alphabet) for _ in range(cols)] for _ in range(rows)]

    def _gen_list(self, name: str, desired_len: int, variant: int):
        n = self.target_len(name, desired_len)
        if n is None:
            return None
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        flags = _array_flags(ex, self.text)
        elem_rule = _rule_of(self.rules, name, "elem")
        lo, hi = _value_range(ex, elem_rule, flags)
        return _gen_int_array(n, self.rng, flags, lo, hi)

    def _gen_tree(self, name: str, desired_len: int, variant: int):
        n = self.target_len(name, desired_len)
        if n is None:
            return None
        ex = [x for x in self.ex_values(name) if isinstance(x, list)]
        flat = [v for a in ex for v in a if isinstance(v, (int, float)) and not isinstance(v, bool)]
        elem_rule = _rule_of(self.rules, name, "elem")
        lo, hi = _value_range(ex, elem_rule, set())
        is_bst = "二叉搜索树" in self.text or "binary search tree" in self.text
        balanced = "完全二叉树" in self.text or "平衡二叉树" in self.text or "complete binary tree" in self.text
        if is_bst:
            if hi - lo + 1 < n:
                hi = lo + n - 1
            values = sorted(self.rng.sample(range(lo, hi + 1), n))
            root = _build_balanced(values)
            return _serialize_tree(root)
        values = [self.rng.randint(lo, hi) for _ in range(n)]
        if balanced:
            root = _build_balanced(values)
        else:
            root = _build_random(values, self.rng)
        return _serialize_tree(root)

    def _gen_nary(self, name: str, desired_len: int):
        # 层序：根 + None + 第一层孩子 + None + 第二层孩子 …
        # 造一个三层、每层 2~3 个孩子的树（节点数 10~13）。
        values = [self.rng.randint(1, 20)]
        level = [values[0]]
        for _depth in range(3):
            nxt = []
            for _ in level:
                kids = self.rng.choice([2, 3])
                values.append(None)
                for _ in range(kids):
                    v = self.rng.randint(1, 20)
                    values.append(v)
                    nxt.append(v)
            level = nxt
        while values and values[-1] is None:
            values.pop()
        return values


def _scalar_ties(builder: _Builder, generated: dict):
    """把示例里「标量 == 某个数组长度」的关系套到生成值上。"""
    for name in builder.names:
        if builder.types.get(name) not in ("integer", "long"):
            continue
        ex_vals = [ex[name] for ex in builder.examples if name in ex]
        if not ex_vals or not all(isinstance(v, int) for v in ex_vals):
            continue
        for other in builder.names:
            if other == name or other not in generated:
                continue
            value = generated[other]
            if isinstance(value, list) and not (value and isinstance(value[0], list)):
                if all(v == len(ex[other]) for ex, v in
                       ((ex, ex[name]) for ex in builder.examples if name in ex and other in ex)) \
                        and any(name in ex and other in ex for ex in builder.examples):
                    generated[name] = len(value)
                    break
            if isinstance(value, list) and value and isinstance(value[0], list):
                if all(len(ex.get(other) or []) and v == len(ex[other][0])
                       for ex, v in ((ex, ex[name]) for ex in builder.examples
                                     if name in ex and other in ex)):
                    generated[name] = len(value[0])
                    break
                if all(v == len(ex.get(other) or []) for ex, v in
                       ((ex, ex[name]) for ex in builder.examples if name in ex and other in ex)):
                    generated[name] = len(value)
                    break


def _tune_scalars(builder: _Builder, generated: dict, variant: int):
    """按常见题型的语义，把标量调到「大概率合法且有意思」的范围。"""
    rng = builder.rng
    # 先套长度相等关系
    _scalar_ties(builder, generated)
    # 图题：n == 最大顶点编号 + 1（0 基）或 n == 最大顶点编号（1 基）
    def max_vertex(value):
        try:
            return max(
                v for row in value for v in row
                if isinstance(v, (int, float)) and not isinstance(v, bool)
            )
        except (TypeError, ValueError):
            return None

    for name in builder.names:
        if builder.types.get(name) not in ("integer", "long"):
            continue
        for other in builder.names:
            if other == name or other not in generated:
                continue
            gv = generated[other]
            if not (isinstance(gv, list) and gv and isinstance(gv[0], list)):
                continue
            rel = []
            for ex in builder.examples:
                if name in ex and other in ex and isinstance(ex[other], list) and ex[other]:
                    mv = max_vertex(ex[other])
                    if mv is not None and isinstance(ex[name], int):
                        rel.append((ex[name], mv))
            if not rel:
                continue
            mv = max_vertex(gv)
            if mv is None:
                continue
            if all(v == mv0 + 1 for v, mv0 in rel):
                generated[name] = mv + 1
                break
            if all(v == mv0 for v, mv0 in rel):
                generated[name] = mv
                break
    # 数组长度
    arr_len = None
    for name in builder.names:
        v = generated.get(name)
        if isinstance(v, list) and v and not isinstance(v[0], list):
            arr_len = len(v)
            break
    # TreeNode 上下文
    tree_root = None
    tree_name = None
    for name in builder.names:
        v = generated.get(name)
        if builder.types.get(name) == "TreeNode" and isinstance(v, list) and v:
            tree_root = v
            tree_name = name
            break
    tree_n = sum(1 for x in tree_root if x is not None) if tree_root else 0
    tree_vals = [x for x in tree_root if x is not None] if tree_root else []

    for name in builder.names:
        if builder.types.get(name) not in ("integer", "long"):
            continue
        lower = name.lower()
        rule = _rule_of(builder.rules, name, "value")
        lo, hi = _bounds(rule)
        if lo is not None or hi is not None:
            # 约束优先：只在约束内调
            pass
        if tree_root and lower in ("k", "cnt"):
            if hi is None or tree_n <= hi:
                generated[name] = rng.randint(1, max(1, tree_n))
            continue
        if tree_root and lower in ("val", "key", "x", "y", "p", "q", "start", "startvalue",
                                    "destvalue", "target", "targetsum", "sum", "limit"):
            if tree_vals:
                generated[name] = rng.choice(tree_vals)
            continue
        if tree_root and lower in ("low", "high"):
            if tree_vals:
                a, b = sorted(rng.sample(tree_vals, 2)) if len(tree_vals) > 1 else (tree_vals[0], tree_vals[0])
                generated[name] = a if lower == "low" else b
            continue
        if tree_root and lower in ("depth", "level"):
            height = 1
            # 树高：按层数算
            queue = [(0, 0)]
            # 从层序数组粗估高度
            nodes = [x for x in tree_root if x is not None]
            height = max(1, int(math.log2(len(nodes) + 1)) + 1)
            generated[name] = rng.randint(1, max(1, height))
            continue
        if arr_len and lower in ("k", "x", "left", "right", "n", "index", "window"):
            if lower == "left":
                generated[name] = rng.randint(1, max(1, arr_len - 1))
            elif lower == "right":
                generated[name] = rng.randint(max(1, generated.get("left", 1)), max(1, arr_len))
            else:
                generated[name] = rng.randint(1, max(1, arr_len))
            continue
        if lower in ("target", "k") and arr_len:
            # 两数之和这类：让 target 真是数组里两个数之和
            if "twosum" in str(builder.meta.get("name") or "").lower() and lower == "target" and arr_len > 1:
                nums = None
                for nm in builder.names:
                    v = generated.get(nm)
                    if isinstance(v, list) and v and not isinstance(v[0], list):
                        nums = v
                        break
                if nums:
                    a, b = rng.sample(nums, 2)
                    generated[name] = a + b
                    continue
        # 兜底：约束内随机（_gen_int 已处理）


def build_complex_cases(no: str, meta: dict, raw: dict, rules: list[dict]) -> list[dict]:
    """返回复杂用例 [{call, expected:""}]（expected 由参考解补）。"""
    method = str(meta.get("name") or "").strip()
    if not method or method in ("solve", "__init__") or method[0].isupper():
        return []
    params = meta.get("params") or []
    if not params:
        return []
    # 原地修改题（void + output.paramindex）：返回值恒为 None，期望没法按返回值比，
    # 这类题只保留原来的边界用例，不追加复杂用例（加了也永远没有参考答案）。
    ret_type = _norm_type(str((meta.get("return") or {}).get("type") or ""))
    output = meta.get("output") or {}
    if ret_type == "void" and isinstance(output.get("paramindex"), int):
        return []
    names = [str(p.get("name") or "") for p in params]
    if any(not n or not re.match(r"^[A-Za-z_]\w*$", n) for n in names):
        return []
    builder = _Builder(no, meta, raw, rules, _example_args(meta, raw))
    use_kwargs = not any(n in {
        "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class",
        "continue", "def", "del", "elif", "else", "except", "finally", "for", "from",
        "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass",
        "raise", "return", "try", "while", "with", "yield",
    } for n in names)

    cases: list[dict] = []
    seen: set[str] = set()
    attempts = 0
    while len(cases) < MAX_COMPLEX and attempts < MAX_COMPLEX * 3:
        variant = attempts
        attempts += 1
        desired = SIZE_B if variant % 2 else SIZE_A
        # 长度关系：所有 string / array 参数如果示例里长度总是相等，就取同一个长度
        generated: dict = {}
        ok = True
        # 先生成数组 / 字符串（它们的长度会被标量 tie 用到）
        for name in names:
            t = builder.types.get(name, "")
            if t in ("TreeNode", "ListNode", "NaryNode", "ListNode[]", "list<TreeNode>"):
                continue
            try:
                value = builder.gen(name, desired, variant)
            except Exception:
                value = None
            if value is None:
                ok = False
                break
            generated[name] = value
        if not ok:
            continue
        for name in names:
            t = builder.types.get(name, "")
            if t not in ("TreeNode", "ListNode", "NaryNode", "ListNode[]", "list<TreeNode>"):
                continue
            try:
                value = builder.gen(name, desired, variant)
            except Exception:
                value = None
            if value is None:
                ok = False
                break
            generated[name] = value
        if not ok:
            continue
        try:
            _tune_scalars(builder, generated, variant)
        except Exception:
            pass
        # 两个树参数的题：isSameTree 一半同、一半不同；subRoot 取 root 的一棵子树
        if "root" in generated and "subRoot" in generated:
            try:
                root_vals = generated["root"]
                nonnull = [i for i, x in enumerate(root_vals) if x is not None]
                if nonnull:
                    pick = rng_pick = builder.rng.choice(nonnull)
                    generated["subRoot"] = [root_vals[pick]]
            except Exception:
                pass
        if builder.types.get("p") == "TreeNode" and builder.types.get("q") == "TreeNode":
            if variant % 2 == 0:
                generated["q"] = list(generated["p"])
        try:
            args = ", ".join(
                (f"{n}={_py(generated[n])}" if use_kwargs else _py(generated[n]))
                for n in names
            )
            call = f"Solution().{method}({args})"
            ast.parse(call, mode="eval")
        except Exception:
            continue
        if call in seen:
            continue
        # 题面约束（长度 / 元素 / 标量）不满足的直接不要
        try:
            from lc_constraints import out_of_constraint_reason
            if out_of_constraint_reason(call, rules):
                continue
        except Exception:
            pass
        seen.add(call)
        cases.append({"call": call, "expected": ""})
    return cases
