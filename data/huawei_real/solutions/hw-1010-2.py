import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    k = int(next(it))
    m = int(next(it))
    a = [int(next(it)) for _ in range(n)]

    cnt = {}
    left = 0
    ans = 0
    for right, x in enumerate(a):
        cnt[x] = cnt.get(x, 0) + 1
        # 破坏限制：曲风种类超过 k，或当前曲风出现次数超过 m
        while len(cnt) > k or cnt[x] > m:
            y = a[left]
            cnt[y] -= 1
            if cnt[y] == 0:
                del cnt[y]
            left += 1
        ans = max(ans, right - left + 1)

    print(ans)


if __name__ == "__main__":
    main()
