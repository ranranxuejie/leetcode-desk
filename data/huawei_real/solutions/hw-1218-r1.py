import sys
from collections import deque


def main():
    data = sys.stdin.read().split()
    if len(data) < 3:
        return
    s = data[0]
    a = int(data[1])
    b = int(data[2])

    # 从左到右把编码切成记号：字母 / 连续数字组成的整数 / 负号
    tokens = []
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if '0' <= ch <= '9':
            j = i
            while j < n and '0' <= s[j] <= '9':
                j += 1
            k = int(s[i:j])
            if k == 0:
                # 重复 0 次会把右侧整段都变成空串，右侧记号可以全部丢弃
                break
            tokens.append(k)
            i = j
        else:
            tokens.append(ch)
            i += 1

    # 从右往左还原：q 保存当前解出的文字；
    # rev=True 表示 q 里存的是真实结果的反序，最后再翻回来。
    q = deque()
    rev = False
    for tok in reversed(tokens):
        if isinstance(tok, int):
            if tok > 1 and q:
                q = deque(list(q) * tok)
        elif tok == '-':
            rev = not rev
        else:
            if rev:
                q.append(tok)
            else:
                q.appendleft(tok)
    if rev:
        q.reverse()
    decoded = ''.join(q)

    L = len(decoded)
    start = a if a >= 0 else L + a
    if start < 0:
        start = 0
    if start > L:
        start = L
    if b == -1:
        ans = decoded[start:]
    else:
        ans = decoded[start:start + b]
    print('"' + ans + '"')


if __name__ == '__main__':
    main()
