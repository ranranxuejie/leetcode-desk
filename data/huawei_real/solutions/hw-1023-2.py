import sys
from bisect import bisect_left
from itertools import permutations


def unique_perms(digits):
    res = set()
    for p in permutations(digits):
        v = 0
        for d in p:
            v = v * 10 + d
        res.add(v)
    return sorted(res)


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    m = int(data[0])
    digits = list(map(int, data[1:1 + m]))
    if m < 2:
        return

    seen = set()
    partitions = []
    for mask in range(1, (1 << m) - 1):
        left = tuple(sorted(digits[i] for i in range(m) if mask >> i & 1))
        right = tuple(sorted(digits[i] for i in range(m) if not (mask >> i & 1)))
        # 只保留左边位数不少于右边（交换左右会在等长划分中覆盖）
        if len(left) < len(right):
            continue
        key = (left, right)
        if key in seen:
            continue
        seen.add(key)
        partitions.append(key)

    best = None
    answers = set()

    def consider(a, b):
        nonlocal best, answers
        if a < b:
            a, b = b, a
        d = a - b
        if best is None or d < best:
            best = d
            answers = {(a, b)}
        elif d == best:
            answers.add((a, b))

    for left, right in partitions:
        if len(left) > len(right):
            # 位数多的一边一定更大：长边升序最小，短边降序最大
            a = int("".join(map(str, left)))
            b = int("".join(map(str, reversed(right))))
            consider(a, b)
        else:
            # 两边位数相同：枚举两边所有不重复排列，二分找最接近的配对
            left_vals = unique_perms(left)
            right_vals = unique_perms(right)
            local_best = None
            local_pairs = []
            for x in left_vals:
                pos = bisect_left(right_vals, x)
                for idx in (pos - 1, pos):
                    if 0 <= idx < len(right_vals):
                        y = right_vals[idx]
                        d = abs(x - y)
                        if local_best is None or d < local_best:
                            local_best = d
                            local_pairs = [(max(x, y), min(x, y))]
                        elif d == local_best:
                            local_pairs.append((max(x, y), min(x, y)))
            for a, b in local_pairs:
                consider(a, b)

    out = [f"{a} {b} {a - b}" for a, b in sorted(answers)]
    sys.stdout.write("\n".join(out))
    if out:
        sys.stdout.write("\n")


if __name__ == "__main__":
    main()
