import sys
import ast


def lcs_len(a, b):
    if len(a) < len(b):
        a, b = b, a
    m = len(b)
    dp = [0] * (m + 1)
    for x in a:
        prev = 0
        for j in range(1, m + 1):
            tmp = dp[j]
            if x == b[j - 1]:
                dp[j] = prev + 1
            elif dp[j - 1] > dp[j]:
                dp[j] = dp[j - 1]
            prev = tmp
    return dp[m]


def fmt(seq):
    return '[' + ','.join("'" + x + "'" for x in seq) + ']'


def main():
    lines = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    if not lines:
        return
    target = ast.literal_eval(lines[0])
    candidates = ast.literal_eval(''.join(lines[1:]))
    if not candidates:
        print('[]')
        return

    best_len = -1
    best = []
    for cand in candidates:
        cur_len = lcs_len(target, cand)
        if cur_len > best_len:
            best_len = cur_len
            best = [cand]
        elif cur_len == best_len:
            best.append(cand)
    print('[' + ','.join(fmt(c) for c in best) + ']')


if __name__ == '__main__':
    main()
