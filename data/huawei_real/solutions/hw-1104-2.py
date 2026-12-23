import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    count = int(data[0])
    flow = list(map(int, data[1:1 + count]))
    expr = ''.join(data[1 + count:])

    stack = []
    cur = 0
    num = 0
    for ch in expr:
        if '0' <= ch <= '9':
            num = num * 10 + (ord(ch) - 48)
        elif ch == '[':
            stack.append((cur, num if num > 0 else 1))
            cur = 0
            num = 0
        elif ch == ']':
            base, times = stack.pop()
            cur = base + times * cur
        else:
            cur += flow[ord(ch) - 97]
    print(cur)


if __name__ == '__main__':
    main()
