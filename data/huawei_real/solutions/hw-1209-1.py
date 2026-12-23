import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    m = int(next(it))
    p = int(next(it))
    k = int(next(it))
    t = [0] * n
    d = [0] * n
    for i in range(n):
        t[i] = int(next(it))
        d[i] = int(next(it))

    def segments(limit):
        if d[0] > limit:
            return n + 1
        cnt = 1
        cur = d[0]
        for i in range(1, n):
            if d[i] > limit:
                return n + 1
            add = d[i] + (k if t[i] != t[i - 1] else 0)
            if cur + add <= limit:
                cur += add
            else:
                cnt += 1
                cur = d[i]
        return cnt

    lo = max(d)
    hi = sum(d) + k * n
    while lo < hi:
        mid = (lo + hi) // 2
        if segments(mid) <= p:
            hi = mid
        else:
            lo = mid + 1
    print(lo)


if __name__ == '__main__':
    main()
