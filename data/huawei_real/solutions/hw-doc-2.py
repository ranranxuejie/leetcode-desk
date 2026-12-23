import sys


def main():
    s = sys.stdin.read().strip()
    out = []
    i = 0
    n = len(s)
    while i < n:
        j = i
        while j < n and s[j] == s[i]:
            j += 1
        cnt = j - i
        out.append((str(cnt) if cnt > 1 else '') + s[i])
        i = j
    print(''.join(out))


if __name__ == '__main__':
    main()
