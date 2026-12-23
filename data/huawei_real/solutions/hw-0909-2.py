import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    gifts = []
    pos = 1
    for _ in range(n):
        gift_id = int(data[pos])
        price = int(data[pos + 1])
        pos += 2
        gifts.append((gift_id, price))

    if n < 4:
        print(0)
        return

    gifts.sort()
    ids = [g[0] for g in gifts]
    prices = [g[1] for g in gifts]

    LIMIT = 10000
    mask = (1 << (LIMIT + 1)) - 1

    # dp[c] 的二进制第 s 位表示：能否用恰好 c 件礼物凑出总价 s
    dp = [0] * 5
    dp[0] = 1
    for p in prices:
        if p > LIMIT:
            continue
        for c in range(4, 0, -1):
            dp[c] |= (dp[c - 1] << p) & mask

    if dp[4] == 0:
        print(0)
        return
    target = dp[4].bit_length() - 1  # 不超过 10000 的最大可达总价

    # suf[c][i]：从第 i 件到末尾选恰好 c 件，能达到哪些总价
    suf = [[0] * (n + 1) for _ in range(5)]
    for i in range(n + 1):
        suf[0][i] = 1
    for i in range(n - 1, -1, -1):
        p = prices[i]
        for c in range(1, 5):
            v = suf[c][i + 1]
            if p <= LIMIT:
                v |= (suf[c - 1][i + 1] << p) & mask
            suf[c][i] = v

    # 按编号从小到大贪心：每次选能补全 target 的最小编号
    chosen = []
    start = 0
    rem = target
    for c in (4, 3, 2, 1):
        for i in range(start, n):
            p = prices[i]
            if p <= rem and (suf[c - 1][i + 1] >> (rem - p)) & 1:
                chosen.append(i)
                rem -= p
                start = i + 1
                break

    print(" ".join(str(ids[i]) for i in chosen))


if __name__ == "__main__":
    main()
