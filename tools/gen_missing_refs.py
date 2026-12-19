#!/usr/bin/env python3
"""给「有题面 + 有官方示例」但还没有参考解的题补一份参考解。

来源：同济大学大模型平台（`app/.env.local` 的 `AGI_BASE_URL` / `AGI_API_KEY` /
`AGI_MODEL`，OpenAI 兼容接口）。生成后必须**通过全部官方示例**才会落盘到
`data/ref_solutions/<题号>.json`，所以它和 `gen_ref_solutions.py` 的可信度口径一致。
期望输出不在这里算 —— 落盘后跑：

    python tools/gen_ref_solutions.py --recompute --scope all-statements --only <题号...>

用法：
    python tools/gen_missing_refs.py --dry-run          # 看会补哪些题
    python tools/gen_missing_refs.py --limit 5          # 先试 5 道
    python tools/gen_missing_refs.py --workers 2        # 全量补（可断点续跑）

只补「有 translatedContent 且 extract_examples 能解析出 ≥1 条示例」的题；
会员锁题（没有题面）和没有可解析示例的题仍然跳过 —— 没有示例就没法验证，
宁可不写参考解，也不能拿没验过的代码去写期望。
"""
from __future__ import annotations

import argparse
import json
import os
import re
import socket
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, os.path.dirname(__file__))
import gen_ref_solutions as G  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = DATA / "ref_solutions"
ENV = ROOT / "app" / ".env.local"


def _force_ipv4() -> None:
    """agi.tongji.edu.cn 同时有 IPv6 记录，不强制 IPv4 会绕过校园 VPN。"""
    original = socket.getaddrinfo

    def wrapper(host, port, family=0, *args, **kwargs):
        if family in (0, socket.AF_UNSPEC):
            family = socket.AF_INET
        return original(host, port, family, *args, **kwargs)

    socket.getaddrinfo = wrapper  # type: ignore[assignment]


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    if not ENV.exists():
        return env
    for line in ENV.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--only", default="")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--attempts", type=int, default=2)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    full = json.loads((DATA / "statements_full.json").read_text(encoding="utf-8-sig"))
    edges = json.loads((DATA / "edge_cases.json").read_text(encoding="utf-8"))
    have = {p.stem for p in OUT.glob("*.json") if not p.name.startswith("_")}
    missing = sorted(set(edges) - have)
    candidates: list[tuple[str, dict, dict, list[dict]]] = []
    for no in missing:
        raw = full.get(no) or {}
        html = raw.get("translatedContent") or ""
        if not html:
            continue
        meta = G.meta_of(raw)
        if not meta.get("name") or not meta.get("params"):
            continue
        examples = G.extract_examples(html)
        if not examples:
            continue
        candidates.append((no, raw, meta, examples))
    if args.only:
        wanted = {part.strip() for part in args.only.split(",") if part.strip()}
        candidates = [item for item in candidates if item[0] in wanted]
    if args.limit:
        candidates = candidates[: args.limit]
    print(f"missing={len(missing)} candidates={len(candidates)}", flush=True)
    if args.dry_run:
        print(json.dumps([item[0] for item in candidates[:60]], ensure_ascii=False))
        return

    env = load_env()
    base = env.get("AGI_BASE_URL", "").rstrip("/")
    key = env.get("AGI_API_KEY", "")
    model = env.get("AGI_MODEL") or "DeepSeek-V4.1-Flash"
    if not base or not key:
        raise SystemExit("app/.env.local 里没有 AGI_BASE_URL / AGI_API_KEY")
    try:
        import requests
    except ImportError:
        raise SystemExit("需要 requests：pip install requests")
    _force_ipv4()

    thread_local = threading.local()

    def session():
        if not hasattr(thread_local, "s"):
            s = requests.Session()
            s.trust_env = False
            s.headers.update({"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
            thread_local.s = s
        return thread_local.s

    def call_model(prompt: str) -> str:
        payload = {
            "model": model,
            "messages": [
                {"role": "system", "content": G.SYSTEM},
                {"role": "user", "content": prompt},
            ],
            "temperature": 0.1,
            "max_tokens": G.MAX_TOKENS,
            "stream": False,
        }
        response = session().post(base + "/chat/completions", json=payload, timeout=G.API_TIMEOUT)
        response.raise_for_status()
        data = response.json()
        return data["choices"][0]["message"].get("content") or ""

    def work(item):
        no, raw, meta, examples = item
        call_meta, prompt_meta = G.resolve_meta(no, meta)
        node_hint = G.node_class_hint(call_meta)
        errors: list[str] = []
        for attempt in range(args.attempts):
            try:
                prompt = G.build_prompt(no, prompt_meta, raw, examples, node_hint)
                text = call_model(prompt)
                code = G.extract_code(text)
                if not code:
                    errors.append("no-code")
                    continue
                ok, _passed, err, _free = G.validate(code, call_meta, examples)
                if ok:
                    payload = {"code": code, "expected": {}, "skipped": []}
                    (OUT / f"{no}.json").write_text(
                        json.dumps(payload, ensure_ascii=False), encoding="utf-8"
                    )
                    return {"no": no, "status": "ok", "attempt": attempt + 1}
                errors.append(err[:200])
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{type(exc).__name__}: {exc}"[:200])
            time.sleep(0.5)
        return {"no": no, "status": "failed", "detail": " | ".join(errors)[:400]}

    results = []
    started = time.time()
    lock = threading.Lock()
    done = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(work, item): item[0] for item in candidates}
        for future in as_completed(futures):
            result = future.result()
            results.append(result)
            with lock:
                done += 1
                print(
                    f"  {result['status']} {result['no']} {str(result.get('detail') or '')[:120]} "
                    f"{done}/{len(candidates)}",
                    flush=True,
                )
    ok = sum(1 for r in results if r["status"] == "ok")
    report = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "seconds": round(time.time() - started),
        "model": model,
        "candidates": len(candidates),
        "ok": ok,
        "failed": len(results) - ok,
        "results": results,
    }
    (OUT / "_missing_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({k: v for k, v in report.items() if k != "results"}, ensure_ascii=False))
    print("done", flush=True)


if __name__ == "__main__":
    main()
