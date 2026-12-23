import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    m = int(data[1])
    layers = list(map(int, data[2:2 + n]))
    if not layers:
        print(1)
        return

    lo, hi = 1, max(layers)
    while lo < hi:
        mid = (lo + hi) // 2
        need = 0
        for value in layers:
            need += (value + mid - 1) // mid
            if need > m:
                break
        if need <= m:
            hi = mid
        else:
            lo = mid + 1
    print(lo)


if __name__ == '__main__':
    main()
