import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    a = list(map(int, data[1:1 + n]))

    def sort_count(arr):
        if len(arr) <= 1:
            return arr, 0
        mid = len(arr) // 2
        left, c1 = sort_count(arr[:mid])
        right, c2 = sort_count(arr[mid:])
        merged = []
        i = j = 0
        cnt = c1 + c2
        while i < len(left) and j < len(right):
            if left[i] <= right[j]:
                merged.append(left[i])
                i += 1
            else:
                merged.append(right[j])
                j += 1
                cnt += len(left) - i
        merged.extend(left[i:])
        merged.extend(right[j:])
        return merged, cnt

    _, ans = sort_count(a)
    print(ans)


if __name__ == '__main__':
    main()
