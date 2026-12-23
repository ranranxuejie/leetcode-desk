import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    q = int(next(it))
    B = int(next(it))
    cost = [int(next(it)) for _ in range(q)]
    value = [int(next(it)) for _ in range(q)]

    # dp[c] = 恰好花 c 元能取得的最大效果，-1 表示该花费不可达
    NEG = -1
    dp = [NEG] * (B + 1)
    dp[0] = 0
    for a, v in zip(cost, value):
        if a > B:
            continue
        for c in range(B, a - 1, -1):
            if dp[c - a] != NEG:
                nv = dp[c - a] + v
                if nv > dp[c]:
                    dp[c] = nv

    best_v = -1
    best_c = -1
    for c in range(1, B + 1):  # 至少选一条渠道
        if dp[c] != NEG and dp[c] > best_v:
            best_v = dp[c]
            best_c = c
    print(best_v, best_c)


if __name__ == '__main__':
    main()
