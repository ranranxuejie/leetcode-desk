import sys
import heapq


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    fruits = []
    idx = 1
    for _ in range(n):
        p = int(data[idx])
        d = int(data[idx + 1])
        idx += 2
        fruits.append((d, p))

    fruits.sort()  # 按最佳售卖期限升序
    heap = []
    for d, p in fruits:
        if d <= 0 or p <= 0:
            continue
        heapq.heappush(heap, p)
        if len(heap) > d:
            heapq.heappop(heap)  # 前 d 天最多卖 d 种，去掉利润最小的
    print(sum(heap))


if __name__ == '__main__':
    main()
