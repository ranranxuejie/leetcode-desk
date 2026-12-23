import sys


def main():
    data = sys.stdin.read().strip()
    if not data:
        return
    left = data.find('[')
    right = data.rfind(']')
    if left == -1 or right == -1:
        return
    n, k = map(int, data[:left].replace(',', ' ').split()[:2])
    nums = list(map(int, data[left + 1:right].replace(',', ' ').split()))
    nums = nums[:n]

    count = {}
    left = 0
    answer = 0
    for right, value in enumerate(nums):
        count[value] = count.get(value, 0) + 1
        while len(count) > k:
            old = nums[left]
            count[old] -= 1
            if count[old] == 0:
                del count[old]
            left += 1
        if right - left + 1 > answer:
            answer = right - left + 1
    print(answer)


if __name__ == '__main__':
    main()
