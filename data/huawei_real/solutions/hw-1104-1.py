import sys


def main():
    text = sys.stdin.read().strip()
    if not text:
        print(0)
        return
    if text.startswith('['):
        end = text.rfind(']')
        inner = text[1:end] if end != -1 else text[1:]
        locations = [int(x) for x in inner.replace('\n', ' ').split(',') if x.strip()]
    else:
        locations = list(map(int, text.split()))

    last = {}
    left = 0
    ans = 0
    for i, x in enumerate(locations):
        if x in last:
            p = last[x]
            if p >= left:
                ans += 1
            if p + 1 > left:
                left = p + 1
        last[x] = i
    print(ans)


if __name__ == '__main__':
    main()
