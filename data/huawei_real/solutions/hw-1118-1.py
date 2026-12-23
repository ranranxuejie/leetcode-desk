import sys


def is_prime(x):
    if x < 2:
        return False
    if x % 2 == 0:
        return x == 2
    d = 3
    while d * d <= x:
        if x % d == 0:
            return False
        d += 2
    return True


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    k = int(data[1])
    nums = list(map(int, data[2:2 + n]))
    flags = [1 if is_prime(x) else 0 for x in nums]

    cur = sum(flags[:k])
    best = cur
    best_start = 0
    for start in range(1, n - k + 1):
        cur += flags[start + k - 1] - flags[start - 1]
        if cur > best:  # 只有严格更大才更新，并列时保留最小起始下标
            best = cur
            best_start = start
    print(best_start)


if __name__ == '__main__':
    main()
