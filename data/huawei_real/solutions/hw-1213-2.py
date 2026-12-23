import ast
import sys
from bisect import bisect_left, bisect_right


def main():
    data = sys.stdin.read().strip()
    if not data:
        return
    n, q, requests, queries = ast.literal_eval('[' + data + ']')

    times = {}
    for model_id, timestamp in requests:
        times.setdefault(model_id, []).append(timestamp)
    for arr in times.values():
        arr.sort()

    answers = []
    for model_id, t, x in queries:
        arr = times.get(model_id)
        if not arr:
            answers.append(0)
        else:
            answers.append(bisect_right(arr, t) - bisect_left(arr, t - x))
    print(','.join(map(str, answers)))


if __name__ == '__main__':
    main()
