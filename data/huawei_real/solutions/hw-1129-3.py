import sys
import ast


def main():
    text = sys.stdin.read().strip()
    if not text:
        return
    seqs, threshold = ast.literal_eval(text)

    # dp[v] = 以数值 v 结尾的「数值连续 + 索引递增」子序列的最大长度。
    # 按原数组顺序扫描，保证索引递增；v 只能接在 v-1 后面。
    dp = [0] * 1026
    best = 0
    end = 0
    for v in seqs:
        cand = dp[v - 1] + 1
        if cand > dp[v]:
            dp[v] = cand
        if dp[v] > best or (dp[v] == best and v > end):
            best = dp[v]
            end = v

    status = 0 if best >= threshold else 1
    ans = [status] + list(range(end - best + 1, end + 1))
    sys.stdout.write('[' + ', '.join(map(str, ans)) + ']\n')


if __name__ == '__main__':
    main()
