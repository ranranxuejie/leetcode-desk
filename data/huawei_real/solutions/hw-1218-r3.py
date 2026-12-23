import sys

INF = 10 ** 18


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    T = int(next(it))
    R = int(next(it))

    dist = [[INF] * (n + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        dist[i][i] = 0
    for _ in range(R):
        a = int(next(it))
        b = int(next(it))
        w = int(next(it))
        if w < dist[a][b]:
            dist[a][b] = w
            dist[b][a] = w

    # Floyd：任意两点之间的最短用时
    for k in range(n + 1):
        dk = dist[k]
        for i in range(n + 1):
            dik = dist[i][k]
            if dik >= INF:
                continue
            di = dist[i]
            for j in range(n + 1):
                nd = dik + dk[j]
                if nd < di[j]:
                    di[j] = nd

    # 只保留能单独从起点往返的打卡点
    nodes = [i for i in range(1, n + 1) if 2 * dist[0][i] <= T]
    m = len(nodes)
    if m == 0:
        print(0)
        return

    d0 = [dist[0][v] for v in nodes]
    d = [[dist[nodes[i]][nodes[j]] for j in range(m)] for i in range(m)]

    # c[i]：进入或离开打卡点 i 至少要付的一条边权，用于估计上界
    c = []
    for v in nodes:
        best = INF
        for j in range(n + 1):
            if j != v and dist[v][j] < best:
                best = dist[v][j]
        c.append(best)
    order_c = sorted(range(m), key=lambda i: c[i])

    memo = {}
    ans = 0

    def dfs(u, mask, tm, cnt):
        nonlocal ans
        if cnt > ans:
            ans = cnt
        if ans == m:
            return
        key = (mask, u)
        old = memo.get(key)
        if old is not None and old <= tm:
            return
        memo[key] = tm

        rem = T - tm
        du = d0 if u < 0 else d[u]
        cand = []
        for i in range(m):
            if (mask >> i) & 1:
                continue
            if du[i] + d0[i] <= rem:
                cand.append(i)
        if cnt + len(cand) <= ans:
            return

        # 上界：每多打卡一个点，至少要再花 c[i]；
        # 按 c 从小到大能装进剩余时间的点数，就是最多还能多打卡的数量。
        cand_set = set(cand)
        rs = rem
        up = cnt
        for i in order_c:
            if i in cand_set:
                if rs < c[i]:
                    break
                rs -= c[i]
                up += 1
        if up <= ans:
            return

        cand.sort(key=lambda i: du[i])
        for i in cand:
            dfs(i, mask | (1 << i), tm + du[i], cnt + 1)
            if ans == m:
                return

    dfs(-1, 0, 0, 0)
    print(ans)


if __name__ == '__main__':
    main()
