import sys
from bisect import bisect_left


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    k = int(data[-1])
    vals = list(map(int, data[:-1]))
    n = len(vals) // 2
    t = vals[:n]
    s = vals[n:2 * n]

    if n == 0 or k <= 0 or k > n:
        print(-1)
        return

    pre = [0] * (n + 1)
    for i, x in enumerate(t, 1):
        pre[i] = pre[i - 1] + x

    INF = 10 ** 60
    dp = [INF] * (n + 1)
    dp[0] = 0

    for _ in range(k):
        nd = [INF] * (n + 1)
        pos = []
        key = []
        for i in range(1, n + 1):
            j = i - 1
            x = dp[j]
            if x < INF:
                # 删除被当前切分点支配的候选点
                while pos and dp[pos[-1]] >= x:
                    pos.pop()
                    key.pop()
                pos.append(j)
                key.append(x + pre[j])
            if not pos:
                continue
            # 非最后一段需要计算跨卡通信耗时；通信计入以 i 结尾的前一阶段
            val = pre[i] + (s[i - 1] if i < n else 0)
            a = bisect_left(key, val)
            if a < len(pos):
                nd[i] = dp[pos[a]]
            if a:
                cand = val - pre[pos[a - 1]]
                if cand < nd[i]:
                    nd[i] = cand
        dp = nd

    print(dp[n] if dp[n] < INF else -1)


if __name__ == "__main__":
    main()
