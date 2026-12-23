import sys
import math


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    N = int(next(it))
    E = int(next(it))
    K = int(next(it))
    x = [float(next(it)) for _ in range(N)]
    w = [float(next(it)) for _ in range(E)]
    for _ in range(E):
        next(it)  # v 线性系数：只做线性变换，本题只输出路由与损失
    s = [0.0] * E
    c = [0] * E
    lines = []
    for i in range(N):
        h = [x[i] * w[j] for j in range(E)]
        m = max(h)
        ex = [math.exp(hj - m) for hj in h]
        z = sum(ex)
        g = [e / z for e in ex]
        for j in range(E):
            s[j] += g[j]
        order = sorted(range(E), key=lambda j: (-g[j], j))[:K]
        for j in order:
            c[j] += 1
        lines.append(' '.join(str(j) for j in order))
    loss = 0.01 * N * sum(s[j] * (c[j] / N) for j in range(E))
    loss = math.floor(loss * 1000 + 1e-9) / 1000
    print('%.3f' % loss)
    print('\n'.join(lines))


if __name__ == '__main__':
    main()
