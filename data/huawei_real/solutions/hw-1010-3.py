import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    points = []
    pos = 1
    for _ in range(n):
        x = int(data[pos])
        y = int(data[pos + 1])
        pos += 2
        points.append((x, y))

    pts = set(points)
    cnt = 0
    for i in range(n):
        x1, y1 = points[i]
        for j in range(i + 1, n):
            x2, y2 = points[j]
            # 把两点当作一条对角线，计算另外两个顶点（可能是半整数，需为整数点）
            a = x1 + x2 - y1 + y2
            b = y1 + y2 + x1 - x2
            c = x1 + x2 + y1 - y2
            d = y1 + y2 - x1 + x2
            if a % 2 or b % 2:
                continue
            if (a // 2, b // 2) in pts and (c // 2, d // 2) in pts:
                cnt += 1

    # 每个正方形有两条对角线，被计算了两次
    print(cnt // 2)


if __name__ == "__main__":
    main()
