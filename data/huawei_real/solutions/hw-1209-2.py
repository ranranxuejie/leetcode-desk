import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    e = int(next(it))
    edges = []
    for _ in range(e):
        a = int(next(it)) - 1
        b = int(next(it)) - 1
        c = int(next(it))
        edges.append((c, a, b))
    edges.sort()

    def mst(skip):
        parent = list(range(n))

        def find(x):
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        total = 0
        cnt = 0
        for i, (c, a, b) in enumerate(edges):
            if i == skip:
                continue
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[ra] = rb
                total += c
                cnt += 1
        return total if cnt == n - 1 else -1

    base = mst(-1)
    if base == -1:
        print(0)
        print(0)
        return
    num = 0
    cost = 0
    for i, (c, a, b) in enumerate(edges):
        t = mst(i)
        if t == -1 or t > base:
            num += 1
            cost += c
    print(num)
    print(cost)


if __name__ == '__main__':
    main()
