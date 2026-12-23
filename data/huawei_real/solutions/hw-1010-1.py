import ast
import sys


def main():
    raw = sys.stdin.read().strip()
    if not raw:
        return
    grid = ast.literal_eval(raw)
    rows = len(grid)
    cols = len(grid[0]) if rows else 0

    best_key = None
    best_pos = None
    for r in range(rows - 1):
        for c in range(cols - 1):
            if (grid[r][c] == 0 and grid[r + 1][c] == 0
                    and grid[r][c + 1] == 0 and grid[r + 1][c + 1] == 0):
                # 距离：区域左上角到屏幕左上角的欧氏距离；平局取行号更小者
                key = (r * r + c * c, r, c)
                if best_key is None or key < best_key:
                    best_key = key
                    best_pos = (r, c)

    if best_pos is None:
        print("[]")
    else:
        print(f"[{best_pos[0]},{best_pos[1]}]")


if __name__ == "__main__":
    main()
