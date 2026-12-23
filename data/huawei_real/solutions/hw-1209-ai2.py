import sys
from collections import deque


def main():
    lines = sys.stdin.read().splitlines()
    if not lines:
        return
    head = lines[0].split()
    if len(head) == 3:
        _, block_num, block_size = head
    else:
        block_num, block_size = head
    block_num = int(block_num)
    block_size = int(block_size)

    free = deque(range(block_num))
    ref = [0] * block_num
    index = {}
    owner = [None] * block_num
    held = {}
    output = []

    for line in lines[1:]:
        line = line.strip()
        if not line:
            continue
        parts = line.split(maxsplit=2)
        op = parts[0]
        req = int(parts[1])

        if op == 'A':
            raw = parts[2] if len(parts) > 2 else '[]'
            if '[' in raw and ']' in raw:
                inner = raw[raw.find('[') + 1:raw.rfind(']')]
            else:
                inner = raw
            tokens = list(map(int, inner.replace(',', ' ').split()))
            chunks = [tuple(tokens[i:i + block_size])
                      for i in range(0, len(tokens), block_size)]

            parent = -1
            blocks = []
            for chunk in chunks:
                bid = index.get((chunk, parent))
                if bid is None:
                    break
                blocks.append(bid)
                parent = bid

            if len(chunks) - len(blocks) > len(free):
                output.append('-1')
                continue

            for bid in blocks:
                ref[bid] += 1
            for chunk in chunks[len(blocks):]:
                bid = free.popleft()
                index[(chunk, parent)] = bid
                owner[bid] = (chunk, parent)
                ref[bid] = 1
                blocks.append(bid)
                parent = bid
            held[req] = blocks
            output.append(' '.join(map(str, sorted(blocks))))

        elif op == 'R':
            for bid in held.pop(req, []):
                ref[bid] -= 1
                if ref[bid] == 0:
                    chunk, parent = owner[bid]
                    del index[(chunk, parent)]
                    owner[bid] = None
                    free.append(bid)

    sys.stdout.write('\n'.join(output))
    if output:
        sys.stdout.write('\n')


if __name__ == '__main__':
    main()
