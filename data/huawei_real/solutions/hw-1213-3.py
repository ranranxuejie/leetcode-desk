import sys
from bisect import bisect_left

LEVEL = {'VIP': 0, 'R1': 1, 'R2': 2, 'R3': 3}


def to_minutes(hhmm):
    hhmm = int(hhmm)
    return hhmm // 100 * 60 + hhmm % 100


def to_hhmm(minutes):
    return minutes // 60 * 100 + minutes % 60


def main():
    lines = [line for line in sys.stdin.read().splitlines() if line.strip()]
    if not lines:
        return
    pos = 0
    n = int(lines[pos].strip())
    pos += 1

    tasks = []
    for _ in range(n):
        uid, when, level, duration = lines[pos].split()
        pos += 1
        tasks.append((LEVEL[level], to_minutes(when), int(uid), int(duration)))
    tasks.sort()

    rank_of = {}
    start_hhmm = {}
    start_times = []
    ranks = []
    clock = 0
    rank = 1
    i = 0
    while i < n:
        j = i + 1
        while j < n and tasks[j][0] == tasks[i][0] and tasks[j][1] == tasks[i][1]:
            j += 1
        for k in range(i, j):
            _, when, uid, duration = tasks[k]
            start = max(clock, when)
            clock = start + duration
            rank_of[uid] = rank
            start_hhmm[uid] = to_hhmm(start)
            start_times.append(start)
            ranks.append(rank)
        rank += j - i
        i = j

    q = int(lines[pos].strip())
    pos += 1
    out = []
    for _ in range(q):
        kind, param = lines[pos].split()
        pos += 1
        if kind == '1':
            out.append(str(rank_of.get(int(param), -1)))
        elif kind == '2':
            out.append(str(start_hhmm.get(int(param), -1)))
        else:
            target = to_minutes(param)
            idx = bisect_left(start_times, target)
            out.append(str(ranks[idx]) if idx < n else '-1')
    sys.stdout.write('\n'.join(out))
    if out:
        sys.stdout.write('\n')


if __name__ == '__main__':
    main()
