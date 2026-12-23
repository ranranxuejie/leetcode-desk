import sys
from bisect import bisect_left


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    types = list(map(int, data[1:1 + n]))
    values = list(map(int, data[1 + n:1 + 2 * n]))
    pref = []
    opidx = []
    res = []
    bal = 0
    for i in range(n):
        if types[i] == 1:
            bal += values[i]
            pref.append(bal)
            opidx.append(i + 1)
        else:
            j = bisect_left(pref, values[i])
            res.append(opidx[j] if j < len(pref) else -1)
    print(' '.join(map(str, res)))


if __name__ == '__main__':
    main()
