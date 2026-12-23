import sys
import math


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    dk = int(next(it))
    dv = int(next(it))

    Q = [[float(next(it)) for _ in range(dk)] for _ in range(n)]
    K = [[float(next(it)) for _ in range(dk)] for _ in range(n)]
    V = [[float(next(it)) for _ in range(dv)] for _ in range(n)]
    mask = [[int(next(it)) for _ in range(n)] for _ in range(n)]

    scale = math.sqrt(dk)
    NEG = -1e30

    lines = []
    for i in range(n):
        qi = Q[i]
        # 1. 原始分数 S_ij = Q_i · K_j（手动实现 Q x K^T）
        # 2. 缩放：除以 sqrt(dk)
        # 3. 掩码：mask[i][j] 为真时置为极小负数
        scores = []
        for j in range(n):
            kj = K[j]
            s = 0.0
            for k in range(dk):
                s += qi[k] * kj[k]
            s /= scale
            if mask[i][j]:
                s = NEG
            scores.append(s)

        # 4. 逐行 Softmax：先减最大值防止 exp 溢出
        mx = max(scores)
        exps = [math.exp(s - mx) for s in scores]
        total = sum(exps)
        weights = [e / total for e in exps]

        # 5. 注意力权重与 V 相乘，得到这一行输出
        row_out = []
        for j in range(dv):
            val = 0.0
            for t in range(n):
                val += weights[t] * V[t][j]
            row_out.append(f"{val:.6f}")
        lines.append(" ".join(row_out))

    sys.stdout.write("\n".join(lines))
    if lines:
        sys.stdout.write("\n")


if __name__ == '__main__':
    main()
