import sys
import math


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    N = int(next(it))
    d = int(next(it))
    H = int(next(it))
    q = [[float(next(it)) for _ in range(d)] for _ in range(N)]
    k = [[float(next(it)) for _ in range(d)] for _ in range(N)]
    score = {}
    C = []
    sqrt_d = math.sqrt(d)
    for t in range(N):
        C.append(t)
        score[t] = 0.0
        us = []
        for j in C:
            dot = 0.0
            for x in range(d):
                dot += q[t][x] * k[j][x]
            us.append(dot / sqrt_d)
        m = max(us)
        ex = [math.exp(u - m) for u in us]
        z = sum(ex)
        for idx, j in enumerate(C):
            score[j] += ex[idx] / z
        if len(C) > H:
            victim = min(C, key=lambda j: (score[j], j))
            C.remove(victim)
    print(','.join('%d:%.2f' % (j, score[j]) for j in C))


if __name__ == '__main__':
    main()
