import sys


def main():
    s = sys.stdin.read().strip()
    nums = [int(x) for x in s.replace('\n', ',').split(',') if x.strip() != '']
    print(min(nums) + max(nums))


if __name__ == '__main__':
    main()
