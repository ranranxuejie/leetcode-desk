#!/usr/bin/env python3
"""把 data/huawei_real/problems.json + solutions/*.py 汇编成前端读的 app/public/data/huawei-real.json。

用法：python tools/build_huawei_real.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'data' / 'huawei_real'
OUT = ROOT / 'app' / 'public' / 'data' / 'huawei-real.json'


def main() -> None:
    data = json.loads((SRC / 'problems.json').read_text(encoding='utf-8'))
    sol_dir = SRC / 'solutions'
    missing = []
    for p in data['problems']:
        f = sol_dir / f"{p['id']}.py"
        if f.exists():
            p['solution'] = f.read_text(encoding='utf-8').strip()
        else:
            p['solution'] = ''
            missing.append(p['id'])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    total_tests = sum(len(p.get('tests', [])) for p in data['problems'])
    print(f"huawei-real.json: {len(data['problems'])} 题 / {len(data['exams'])} 场 / {total_tests} 条测试")
    print(f"  -> {OUT} ({OUT.stat().st_size // 1024} KB)")
    if missing:
        print('  ! 缺参考解:', ', '.join(missing))


if __name__ == '__main__':
    main()
