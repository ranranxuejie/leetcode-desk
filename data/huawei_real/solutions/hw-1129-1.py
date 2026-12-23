import sys


def main():
    # 输入形如 "ABAB",2（也兼容 s 与 k 分两行给出的写法）。
    tokens = (
        sys.stdin.read()
        .replace('"', ' ')
        .replace('\u201c', ' ')
        .replace('\u201d', ' ')
        .replace(',', ' ')
        .split()
    )
    if not tokens:
        return
    s = tokens[0]
    k = int(tokens[1])

    best = 0
    # 最终稳定时段的字符一定是 A~F 之一，枚举目标字符，窗口内非目标字符数就是修改次数。
    for target in 'ABCDEF':
        left = 0
        changes = 0
        for right, ch in enumerate(s):
            if ch != target:
                changes += 1
            while changes > k:
                if s[left] != target:
                    changes -= 1
                left += 1
            length = right - left + 1
            if length > best:
                best = length
    print(best)


if __name__ == '__main__':
    main()
