import sys


def main():
    line = sys.stdin.readline().rstrip('\r\n')
    parts = line.split(' ')
    if len(parts) != 3:
        print(0)
        return
    a, op, b = parts
    if not (a.isdigit() and b.isdigit()) or op not in ('+', '-'):
        print(0)
        return
    x, y = int(a), int(b)
    print(x + y if op == '+' else x - y)


if __name__ == '__main__':
    main()
