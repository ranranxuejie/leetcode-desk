import sys
from collections import defaultdict


def main():
    tokens = sys.stdin.read().split()
    adj = defaultdict(list)
    for i in range(0, len(tokens) - 1, 2):
        u = tokens[i]
        v = tokens[i + 1]
        adj[u].append(v)

    # 反向排序，pop() 时取出字典序最小的目标设备
    for u in adj:
        adj[u].sort(reverse=True)

    stack = ["Core-SW-01"]
    order = []
    while stack:
        u = stack[-1]
        if adj[u]:
            stack.append(adj[u].pop())
        else:
            order.append(stack.pop())

    order.reverse()
    print(" ".join(order))


if __name__ == "__main__":
    main()
