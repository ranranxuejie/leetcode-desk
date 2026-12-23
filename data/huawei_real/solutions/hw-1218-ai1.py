import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    n = int(next(it))
    d = int(next(it))
    lam = float(next(it))

    X = [[0.0] * d for _ in range(n)]
    y = [0.0] * n
    for i in range(n):
        for j in range(d):
            X[i][j] = float(next(it))
        y[i] = float(next(it))

    q = int(next(it))
    queries = [[float(next(it)) for _ in range(d)] for _ in range(q)]

    # 1. 对每一列特征和目标做均值中心化
    mu = [sum(X[i][j] for i in range(n)) / n for j in range(d)]
    ybar = sum(y) / n

    # 2. 构造增广矩阵 [Xc^T Xc + lambda * I | Xc^T yc]
    A = [[0.0] * (d + 1) for _ in range(d)]
    for i in range(n):
        xc = [X[i][j] - mu[j] for j in range(d)]
        yc = y[i] - ybar
        for a in range(d):
            va = xc[a]
            A[a][d] += va * yc
            row = A[a]
            for b in range(d):
                row[b] += va * xc[b]
    for j in range(d):
        A[j][j] += lam

    # 3. 高斯消元（列主元）解线性方程组，不显式求逆
    for col in range(d):
        piv = col
        best = abs(A[col][col])
        for r in range(col + 1, d):
            val = abs(A[r][col])
            if val > best:
                best = val
                piv = r
        if piv != col:
            A[col], A[piv] = A[piv], A[col]
        pv = A[col][col]
        if pv == 0.0:
            continue
        row = A[col]
        for j in range(col, d + 1):
            row[j] /= pv
        for r in range(d):
            if r == col:
                continue
            factor = A[r][col]
            if factor != 0.0:
                rr = A[r]
                for j in range(col, d + 1):
                    rr[j] -= factor * row[j]

    w = [A[j][d] for j in range(d)]

    # 4. 截距不参与正则化：b = ybar - w^T mu
    b = ybar - sum(w[j] * mu[j] for j in range(d))

    # 5. 对每个查询特征计算 w^T z + b，保留 6 位小数
    out = []
    for z in queries:
        val = b
        for j in range(d):
            val += w[j] * z[j]
        out.append(f"{val:.6f}")
    sys.stdout.write("\n".join(out))
    if out:
        sys.stdout.write("\n")


if __name__ == '__main__':
    main()
