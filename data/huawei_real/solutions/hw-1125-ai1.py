import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    B = int(data[1])

    weights = []
    values = []
    idx = 2
    for _ in range(n):
        weights.append(int(data[idx]))
        values.append(int(data[idx + 1]))
        idx += 2

    if n == 0:
        print(0)
        return
    if B < 0:
        B = 0
    B = min(B, sum(weights))

    # prev2 = 前 i-2 个片段的最优解，prev1 = 前 i-1 个片段的最优解
    prev2 = [0] * (B + 1)
    prev1 = [0] * (B + 1)
    for w, v in zip(weights, values):
        cur = prev1[:]  # 不选第 i 个片段
        if w <= B:
            for b in range(w, B + 1):
                cand = prev2[b - w] + v  # 选第 i 个片段，则第 i-1 个不能选
                if cand > cur[b]:
                    cur[b] = cand
        prev2, prev1 = prev1, cur
    print(prev1[B])


if __name__ == '__main__':
    main()
