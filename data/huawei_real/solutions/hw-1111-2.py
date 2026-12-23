import sys
from collections import deque


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    m = int(next(it))
    n = int(next(it))
    k = int(next(it))
    sx = int(next(it))
    sy = int(next(it))
    ex = int(next(it))
    ey = int(next(it))
    grid = [[int(next(it)) for _ in range(n)] for _ in range(m)]

    covered = [[False] * n for _ in range(m)]
    dq = deque()
    for i in range(m):
        for j in range(n):
            if grid[i][j] == 1:
                covered[i][j] = True
                dq.append((i, j))
    dist_tower = [[0] * n for _ in range(m)]
    while dq:
        i, j = dq.popleft()
        if dist_tower[i][j] == k:
            continue
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ni, nj = i + di, j + dj
            if 0 <= ni < m and 0 <= nj < n and not covered[ni][nj]:
                covered[ni][nj] = True
                dist_tower[ni][nj] = dist_tower[i][j] + 1
                dq.append((ni, nj))

    if not covered[sx][sy] or not covered[ex][ey]:
        print(-1)
        return

    dist = [[-1] * n for _ in range(m)]
    dist[sx][sy] = 0
    dq = deque([(sx, sy)])
    while dq:
        i, j = dq.popleft()
        if (i, j) == (ex, ey):
            print(dist[i][j])
            return
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ni, nj = i + di, j + dj
            if 0 <= ni < m and 0 <= nj < n and covered[ni][nj] and dist[ni][nj] == -1:
                dist[ni][nj] = dist[i][j] + 1
                dq.append((ni, nj))
    print(-1)


if __name__ == '__main__':
    main()
