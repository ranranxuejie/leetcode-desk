import sys
import ast
from collections import deque


def main():
    text = sys.stdin.read().strip()
    if not text:
        return
    k, grid = ast.literal_eval(text)

    rows = len(grid)
    cols = len(grid[0]) if rows else 0
    seen = [[False] * cols for _ in range(rows)]
    sums = []

    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == 0 or seen[r][c]:
                continue
            # 四方向连通块：BFS 累加该矿区的总储量。
            seen[r][c] = True
            q = deque([(r, c)])
            total = 0
            while q:
                x, y = q.popleft()
                total += grid[x][y]
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if (
                        0 <= nx < rows
                        and 0 <= ny < cols
                        and not seen[nx][ny]
                        and grid[nx][ny] > 0
                    ):
                        seen[nx][ny] = True
                        q.append((nx, ny))
            sums.append(total)

    sums.sort()
    print(sums[k - 1] if len(sums) >= k else -1)


if __name__ == '__main__':
    main()
