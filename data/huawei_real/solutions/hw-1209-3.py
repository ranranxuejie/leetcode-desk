import sys
import heapq


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    it = iter(data)
    R = int(next(it))
    C = int(next(it))
    L = int(next(it))
    grid = [next(it) for _ in range(R)]
    start = end = None
    bidx = {}
    for r in range(R):
        for c in range(C):
            ch = grid[r][c]
            if ch == 'S':
                start = (r, c)
            elif ch == 'E':
                end = (r, c)
            elif ch == 'B':
                bidx[(r, c)] = len(bidx)

    sr, sc = start
    INF = 10**9
    dist = {(sr, sc, 0, 0): 0}
    pq = [(0, sr, sc, 0, 0)]
    ans = -1
    while pq:
        cost, r, c, mask, cards = heapq.heappop(pq)
        if cost > L:
            break
        if dist.get((r, c, mask, cards)) != cost:
            continue
        if (r, c) == end:
            ans = cost
            break
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nr, nc = r + dr, c + dc
            if not (0 <= nr < R and 0 <= nc < C):
                continue
            ch = grid[nr][nc]
            if ch == 'W':
                continue
            nmask, ncards, ncost = mask, cards, cost
            if ch == 'M':
                if cards == 0:
                    continue
                ncards = cards - 1
                ncost += 5
            else:
                ncost += 1
                if ch == 'B':
                    bit = bidx[(nr, nc)]
                    if not (mask >> bit) & 1:
                        nmask = mask | (1 << bit)
                        ncards = cards + 1
            if ncost > L:
                continue
            key = (nr, nc, nmask, ncards)
            if ncost < dist.get(key, INF):
                dist[key] = ncost
                heapq.heappush(pq, (ncost, nr, nc, nmask, ncards))
    print(ans)


if __name__ == '__main__':
    main()
