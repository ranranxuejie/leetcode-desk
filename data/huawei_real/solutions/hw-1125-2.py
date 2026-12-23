import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    tokens = data[1:1 + n]
    target = int(data[1 + n])
    if not tokens or tokens[0] == '#':
        return

    vals = [0] * n
    left = [-1] * n
    right = [-1] * n
    vals[0] = int(tokens[0])
    cnt = 1
    idx = 1
    q = [0]
    qi = 0
    while qi < len(q) and idx < n:
        u = q[qi]
        qi += 1
        if idx < n:
            if tokens[idx] != '#':
                vals[cnt] = int(tokens[idx])
                left[u] = cnt
                q.append(cnt)
                cnt += 1
            idx += 1
        if idx < n:
            if tokens[idx] != '#':
                vals[cnt] = int(tokens[idx])
                right[u] = cnt
                q.append(cnt)
                cnt += 1
            idx += 1

    res = []
    path = []

    def dfs(u, s):
        path.append(vals[u])
        s += vals[u]
        if left[u] == -1 and right[u] == -1:
            if s == target:
                res.append(path.copy())
        else:
            if left[u] != -1:
                dfs(left[u], s)
            if right[u] != -1:
                dfs(right[u], s)
        path.pop()

    dfs(0, 0)
    for p in res:
        print(' '.join(map(str, p)))


if __name__ == '__main__':
    main()
