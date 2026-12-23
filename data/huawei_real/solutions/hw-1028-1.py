import sys
from collections import Counter, defaultdict
from math import log2

EPS = 1e-9


def entropy(counts):
    total = sum(counts)
    return -sum((c / total) * log2(c / total) for c in counts if c)


def build(rows, cols):
    cnt = Counter(r[-1] for r in rows)
    # 多数类；票数相同时取较小的标签
    pred = min(cnt, key=lambda x: (-cnt[x], x))
    if len(cnt) == 1 or not cols:
        return pred

    best = float("inf")
    feat = -1
    for j in cols:
        groups = defaultdict(Counter)
        for r in rows:
            groups[r[j]][r[-1]] += 1
        # 最小化条件熵等价于最大化信息增益
        val = 0.0
        for c in groups.values():
            val += sum(c.values()) * entropy(c.values())
        # 增益相同时保留索引更小的特征
        if val < best - EPS:
            best = val
            feat = j

    parts = defaultdict(list)
    for r in rows:
        parts[r[feat]].append(r)
    rest = [j for j in cols if j != feat]
    children = {v: build(sub, rest) for v, sub in parts.items()}
    return (feat, children, pred)


def predict(tree, x):
    node = tree
    while isinstance(node, tuple):
        feat, children, pred = node
        node = children.get(x[feat], pred)
    return node


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    m = int(next(it))
    rows = [[int(next(it)) for _ in range(m + 1)] for _ in range(n)]
    q = int(next(it))
    tree = build(rows, list(range(m)))
    out = []
    for _ in range(q):
        x = [int(next(it)) for _ in range(m)]
        out.append(str(predict(tree, x)))
    sys.stdout.write("\n".join(out))
    if out:
        sys.stdout.write("\n")


if __name__ == "__main__":
    main()
