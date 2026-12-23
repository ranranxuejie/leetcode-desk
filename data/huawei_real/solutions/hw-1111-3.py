import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    w = int(next(it))
    n = int(next(it))
    weight = [0] * n
    value = [0] * n
    for i in range(n):
        weight[i] = int(next(it))
        value[i] = int(next(it))
    depends = [int(next(it)) for _ in range(n)]

    children = [[] for _ in range(n)]
    roots = []
    for i, p in enumerate(depends):
        if p == -1:
            roots.append(i)
        else:
            children[p].append(i)

    order = []
    after = []

    def dfs(u):
        order.append(u)
        for v in children[u]:
            dfs(v)
        after.append(u)

    for r in roots:
        dfs(r)
    # order = preorder; compute subtree end index for each position
    pos = {u: i for i, u in enumerate(order)}
    end = [0] * (len(order) + 1)
    # compute via iterative postorder sizes
    size = [0] * n
    for u in reversed(after):
        size[u] = 1 + sum(size[v] for v in children[u])
    for i, u in enumerate(order):
        end[i] = i + size[u]
    end[len(order)] = len(order)

    NEG = -10**18
    # dp[i][j]: max value using items from preorder i.. with capacity j
    dp_next = [0] * (w + 1)
    dp_all = [None] * (len(order) + 1)
    dp_all[len(order)] = dp_next
    for i in range(len(order) - 1, -1, -1):
        u = order[i]
        skip = dp_all[end[i]]
        cur = [0] * (w + 1)
        wu = weight[u]
        vu = value[u]
        take_base = dp_all[i + 1]
        for j in range(w + 1):
            best = skip[j]
            if j >= wu:
                cand = take_base[j - wu] + vu
                if cand > best:
                    best = cand
            cur[j] = best
        dp_all[i] = cur
    print(dp_all[0][w])


if __name__ == '__main__':
    main()
