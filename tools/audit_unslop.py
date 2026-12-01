"""Unslop 审计：把「AI 味」的可量化特征扫一遍，输出计数 + 位置。

用法（仓库根目录）：
    python tools/audit_unslop.py            # 只看汇总
    python tools/audit_unslop.py --list     # 连每条命中一起列出来

规则来源：https://github.com/heydamir/unslop （CC BY 4.0，作者 Damir Sokolovsky）
九遍法里可被脚本检查的那几条：全大写/加宽字距的小标签、色相渐变、彩色光晕、
无理由的循环动效、emoji 当图标、装饰性编号、短文案结尾句号、感叹号、emoji。
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app" / "src"

CHECKS = [
    (
        "全大写 / 加宽字距的小标签",
        "tell",
        ["styles/*.css"],
        re.compile(r"text-transform:\s*uppercase|letter-spacing:\s*var\(--ls-(?:wide|caps)\)"),
    ),
    (
        "色相渐变（accent/success/info/danger 之间的渐变）",
        "tell",
        ["styles/*.css"],
        # 只认「跨色相」的渐变：同色系明暗过渡（骨架屏、select 箭头）是允许的
        re.compile(
            r"(?:linear|radial)-gradient\([^)]*(?:--accent|--success|--info|--danger|--amber|--green|--red|--blue)"
        ),
    ),
    (
        "彩色光晕（box-shadow 里带 accent/glow）",
        "tell",
        ["styles/*.css"],
        re.compile(r"box-shadow:[^;]*(?:accent-glow|--glow|accent-spot)"),
    ),
    (
        "无理由的循环动效（animation: ... infinite）",
        "tell",
        ["styles/*.css"],
        # 加载转圈（spin）是在解释「正在发生什么」，属于功能性动效，不算
        re.compile(r"animation:(?![^;]*\bspin\b)[^;]*\binfinite\b"),
    ),
    (
        "emoji 当图标",
        "tell",
        ["**/*.tsx", "styles/*.css"],
        re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]"),
    ),
    (
        "装饰性编号（01 / 02 / 03）",
        "tell",
        ["pages/*.tsx", "components/*.tsx"],
        re.compile(r">0[1-9]<|\b0[1-9]\s*//"),
    ),
    (
        "界面文案里的感叹号",
        "tell",
        ["pages/*.tsx", "components/*.tsx"],
        re.compile(r"[\u4e00-\u9fff][！!]"),
    ),
    (
        "transition-all / hover:scale",
        "tell",
        ["styles/*.css"],
        re.compile(r"transition:\s*all\b|hover:scale-"),
    ),
]

SUMMARY = [
    (
        "eyebrow 小标签用法",
        ["pages/*.tsx", "components/*.tsx"],
        re.compile(r'className="eyebrow'),
    ),
    (
        "装饰性图标（lucide 引入的装饰用途）",
        ["pages/*.tsx", "components/*.tsx"],
        re.compile(r"<Sparkles|<Flame|<Target\b"),
    ),
]


def scan(patterns, pattern):
    hits = []
    seen = set()
    for glob_pat in patterns:
        for path in APP.glob(glob_pat):
            if path in seen or not path.is_file():
                continue
            seen.add(path)
            try:
                text = path.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            for lineno, line in enumerate(text.splitlines(), 1):
                stripped = line.strip()
                if stripped.startswith(("/*", "*", "//")):
                    continue
                if pattern.search(line):
                    hits.append((path.relative_to(ROOT), lineno, line.strip()[:110]))
    return hits


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--list", action="store_true", help="列出每条命中")
    args = parser.parse_args()

    total = 0
    print("=== unslop 审计（可脚本化的部分）===\n")
    for name, kind, files, pattern in CHECKS:
        hits = scan(files, pattern)
        total += len(hits)
        mark = "OK " if not hits else "!! "
        print(f"{mark}{name}: {len(hits)}")
        if hits and args.list:
            for rel, lineno, line in hits[:20]:
                print(f"     {rel}:{lineno}  {line}")
    print()
    for name, files, pattern in SUMMARY:
        hits = scan(files, pattern)
        print(f"   {name}: {len(hits)}")
    print(f"\n合计需要人工判断的命中：{total}")
    print("提示：数量不等于质量，`--list` 看位置后按九遍法（间距/颜色/图标/文案/字体/布局/细节/视觉/动效）逐项判断。")
    return 0 if total == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
