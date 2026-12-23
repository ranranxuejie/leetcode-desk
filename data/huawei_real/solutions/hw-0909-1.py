import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    k = int(data[-1])
    power = list(map(int, data[:-1]))
    n = len(power)

    ans = 0
    stack = []
    # 从左往右：找左侧最近的严格更大值
    for i in range(n):
        while stack and power[stack[-1]] <= power[i]:
            stack.pop()
        if stack and i - stack[-1] <= k:
            ans += power[i] * (i - stack[-1])
        stack.append(i)

    stack = []
    # 从右往左：找右侧最近的严格更大值
    for i in range(n - 1, -1, -1):
        while stack and power[stack[-1]] <= power[i]:
            stack.pop()
        if stack and stack[-1] - i <= k:
            ans += power[i] * (stack[-1] - i)
        stack.append(i)

    print(ans)


if __name__ == "__main__":
    main()
