import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    c = int(data[1])
    a = list(map(int, data[2:2 + n]))
    total = sum(a) - c * n
    s = sorted(a)
    benefit = 0
    k = n // 2
    for i in range(min(k, n)):
        if s[i] < c:
            benefit += c - s[i]
        else:
            break
    print(total + benefit)


if __name__ == '__main__':
    main()
