import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    m = int(next(it))
    pri = [int(next(it)) for _ in range(n)]

    parent = list(range(n))
    size = [1] * n
    best = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for _ in range(m):
        x = int(next(it))
        y = int(next(it))
        rx, ry = find(x), find(y)
        if rx == ry:
            continue
        if size[rx] < size[ry]:
            rx, ry = ry, rx
        parent[ry] = rx
        size[rx] += size[ry]
        a, b = best[rx], best[ry]
        if pri[b] > pri[a] or (pri[b] == pri[a] and b < a):
            best[rx] = b

    q = int(next(it))
    queries = [int(next(it)) for _ in range(q)]
    sys.stdout.write(" ".join(str(best[find(z)]) for z in queries))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
