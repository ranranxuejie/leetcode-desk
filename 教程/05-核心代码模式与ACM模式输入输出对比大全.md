# 05 · 核心代码模式与 ACM 模式输入输出对比大全

在面试和机考中，「算法思路写得出来，却卡在 ACM 输入输出解析或打印格式上」是最可惜的丢分项。这份手册把 **核心代码模式（LeetCode 风格）** 与 **ACM 模式（华为机考 / 牛客 / 赛码网 / 本应用「测试 → ACM」）** 的全部常见数据结构与 IO 套路一对一对照拆解，读完就能直接套模板。

| 对比维度 | 核心代码模式（LeetCode） | ACM 模式（华为机考 / 笔试） |
|---|---|---|
| 代码入口 | `class Solution:` 的指定方法 | 从 `import sys` 到 `if __name__ == "__main__":` 的完整程序 |
| 数据输入 | 参数已由判题机解析好（`nums: List[int]`） | 自己读 `sys.stdin` 文本并做类型转换、切分或建树建图 |
| 数据输出 | `return` 返回值 | `print(...)` 或 `sys.stdout.write(...)` 严格按格式输出 |
| 节点定义 | 平台预置 `ListNode` / `TreeNode` | **必须自己手写类定义与建链/建树辅助函数** |
| 换行与空格 | 无需关心，直接比对对象值 | 多组空行、行尾 `\r\n`、首尾空格、列表空格全都能导致 WA |
| 本应用对应入口 | 题库练习 / 测试中心「核心代码」 | 侧边栏「测试 → 华为机考模拟 / ACM 模式」 |

---

## 1. ACM 通用骨架与 4 种输入读取姿势

核心代码模式只写算法函数；ACM 模式建议永远采用**「外层解耦读取 → 内层纯函数求解 → 统一格式化输出」**，这样既方便调试，也能直接复用核心代码逻辑。

### 通用对比模板

```python
# === 核心代码模式 ===
class Solution:
    def solveProblem(self, nums: List[int], k: int) -> int:
        # 直接拿 nums 和 k 写逻辑
        return 0
```

```python
# === ACM 模式推荐通用骨架 ===
import sys

# 递归深度默认仅 1000，DFS/树/图/回溯题务必提前调大
sys.setrecursionlimit(10**6)


def solve_problem(nums: list[int], k: int) -> int:
    # 纯算法逻辑：与核心代码模式完全一致
    return 0


def main() -> None:
    data = sys.stdin.read().split()
    if not data:
        return
    # 1. 读取输入 -> 转成 nums, k
    # 2. ans = solve_problem(nums, k)
    # 3. print(ans)


if __name__ == "__main__":
    main()
```

### Python 4 种读输入方式速查对比

| 读取方式 | 适用场景 | 优点 | 注意事项 / 避坑点 |
|---|---|---|---|
| `input()` | 小数据、严格逐行结构 | 直观，自动去掉末尾换行 | 数据量大（> 10^5 行）慢；读完最后一行会抛 `EOFError` |
| `sys.stdin.readline()` | 大数据逐行读（尤其是含空格字符串） | 比 `input()` 快约 3~5 倍 | **会保留末尾 `\n` / `\r\n`**，务必 `.rstrip("\r\n")` |
| `sys.stdin.read().splitlines()` | 已知每行有明确含义（如本应用 ACM 考场） | 保留行边界且自动去换行 | 注意过滤或保留题目特意要求的空行 |
| `sys.stdin.read().split()` | 纯数字/单词流、换行不确定的机考题 | 无视空格数量和多余换行，用下标 `idx` 推进最稳 | **不能用于需要保留字符串内部空格的题** |

> 实战建议：如果题面**全是数字或单个单词**，用 `tokens = sys.stdin.read().split()` 配指针 `idx = 0`（遇到回车/空格不规范的测评数据也能一次过）；如果题面**需要整行字符串或矩阵每行边界**，用 `lines = sys.stdin.read().splitlines()` 或 `sys.stdin.readline().rstrip("\r\n")`。

---

## 2. 场景一：单组固定输入（整数、浮点、一维数组）

### 2.1 空格分隔数字 + 一维数组（机考与本应用「测试 → ACM 考场」标准格式）

在标准 ACM 机考与本应用「测试 → ACM」模式中，一维数组统一采用**「第一行长度 `n`，第二行 `n` 个空格分隔元素」**（空数组为 `0`），不再带 `[`、`]` 或逗号，例如 LC 1 两数之和：
```text
4
2 7 11 15
9
```
对应的标准输出也是**单个空格分隔**的下标：
```text
0 1
```

```python
# === 核心代码模式（示例：LC 1 两数之和） ===
class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, x in enumerate(nums):
            if target - x in seen:
                return [seen[target - x], i]
            seen[x] = i
        return []
```

```python
# === ACM 模式（空格分隔） ===
import sys


def two_sum(nums: list[int], target: int) -> list[int]:
    seen = {}
    for i, x in enumerate(nums):
        if target - x in seen:
            return [seen[target - x], i]
        seen[x] = i
    return []


def solve() -> None:
    lines = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    if len(lines) < 3:
        return
    # 第一行 n，第二行 nums，第三行 target
    _n = int(lines[0])
    nums = list(map(int, lines[1].split()))
    target = int(lines[2])
    ans = two_sum(nums, target)
    # 机考常用空格输出：0 1
    print(" ".join(map(str, ans)))


if __name__ == "__main__":
    solve()
```

### 2.2 JSON / 逗号数组格式（部分在线笔试补充格式）

少数老平台或自定义题面会把数组直接写成字面量，例如：
```text
[2,7,11,15]
9
```
此时直接用 `json.loads` 解析比手写 `split(",")` 更安全（还能顺带兼容二维数组和字符串数组）：

```python
import json
import sys


def solve() -> None:
    lines = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    if len(lines) < 2:
        return
    nums = json.loads(lines[0])
    target = int(lines[1])
    ans = two_sum(nums, target)
    # 若题目要求输出列表字面量 [0,1]，用紧凑 JSON（不加多余空格）
    print(json.dumps(ans, separators=(",", ":")))


if __name__ == "__main__":
    solve()
```

> 记忆口诀：空格列表用 `list(map(int, line.split()))`；逗号列表 `[1,2,3]` 用 `json.loads(line)` 或 `list(map(int, line.strip("[] ").split(",")))`。

---

## 3. 场景二：多组测试数据（T 组 / EOF / 哨兵终止 / 空行）

多组数据是机考 WA 的重灾区，最常见错误是**上一组的全局变量、哈希表或 `dp` 数组没清空**，以及**最后一组没有换行时触发 `EOFError`**。

| 多组形态 | 输入特征 | 推荐读取写法 |
|---|---|---|
| 类型 1：先给组数 `T` | 第一行一个整数 `T`，后跟 `T` 组数据 | `it = iter(sys.stdin.read().split()); t = int(next(it))` |
| 类型 2：读到文件末尾（EOF） | 没有写多少组，一直读到没有输入为止 | `for line in sys.stdin:` 或 `while idx < len(tokens):` |
| 类型 3：哨兵值终止 | 读到 `0`、`0 0` 或 `-1` 时立即退出 | `if a == 0 and b == 0: break` |
| 类型 4：组间带空行 / 有输出空行 | 每组数据之间夹了空行，或要求每组结果空一行 | 读数据时跳过空行；输出时收集到 `out` 统一 `"\n".join(out)` |

### 四种写法对照代码

```python
import sys


def calc(a: int, b: int) -> int:
    return a + b


# 写法 A：指定 T 组（每组两个数，无视中间有多少空行/换行）
def mode_t_cases() -> None:
    tokens = sys.stdin.read().split()
    if not tokens:
        return
    it = iter(tokens)
    t = int(next(it))
    out = []
    for _ in range(t):
        a, b = int(next(it)), int(next(it))
        out.append(str(calc(a, b)))
    sys.stdout.write("\n".join(out) + "\n")


# 写法 B：不定组直到 EOF（按行读取，允许每行有不定个数）
def mode_eof_lines() -> None:
    out = []
    for raw in sys.stdin:
        line = raw.strip()
        if not line:  # 跳过多余空行
            continue
        nums = list(map(int, line.split()))
        out.append(str(sum(nums)))
    if out:
        sys.stdout.write("\n".join(out) + "\n")


# 写法 C：哨兵终止（如读到 0 0 停止，且不输出最后那行 0 0）
def mode_sentinel() -> None:
    out = []
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        a, b = map(int, line.split())
        if a == 0 and b == 0:
            break
        out.append(str(calc(a, b)))
    if out:
        sys.stdout.write("\n".join(out) + "\n")
```

---

## 4. 场景三：字符串与含空格文本（最易踩坑）

### 4.1 为什么 `.strip()` 有时会毁掉你的答案？

- 如果题目给的是**带前导/尾随空格**的句子（例如反转字符串中的单词 LC 151，或解析命令参数），调用 `.strip()` 会把关键空格删掉。
- **正确姿势**：永远只去换行符——用 `.rstrip("\r\n")`，而不是 `.strip()`。

### 4.2 先读一个整数 `n`，再读 `n` 行含空格字符串

```python
import sys


def solve() -> None:
    # 第一行可能是 n，后面每行是一整句包含空格的文本
    first = sys.stdin.readline()
    if not first:
        return
    n = int(first.strip())
    sentences = [sys.stdin.readline().rstrip("\r\n") for _ in range(n)]
    for s in sentences:
        # 即使原句首尾有空格，也完整保留下来给算法处理
        words = s.split()
        print(" ".join(reversed(words)))


if __name__ == "__main__":
    solve()
```

### 4.3 引号包裹字符串 & 华为 OD 工程模拟高频分隔符

在本应用 ACM 考场或 JSON 格式输入中，字符串参数可能带双引号（如 `"abcabcbb"`）；而华为机考常考逗号、分号、冒号混合解析（如 `a:1,b:2;c:3`）：

```python
import json
import sys

# 1) 兼容带引号的单个字符串参数："abcabcbb" 或直接 abcabcbb
raw = sys.stdin.readline().rstrip("\r\n")
if raw.startswith('"') and raw.endswith('"') and len(raw) >= 2:
    s = json.loads(raw)
else:
    s = raw

# 2) 解析华为工程模拟题常见的分隔符与键值对：k1=v1;k2=v2 或 a,b,c
line = "cpu=80,mem=60,disk=40"
pairs = {}
for item in line.split(","):
    if "=" in item:
        k, v = item.split("=", 1)
        pairs[k.strip()] = int(v.strip())
```

---

## 5. 场景四：二维矩阵与字符网格（DFS/BFS/DP 高频）

### 核心代码模式 vs ACM 模式对比

```python
# === 核心代码模式（示例：岛屿数量 / 矩阵路径） ===
class Solution:
    def numIslands(self, grid: List[List[str]]) -> int:
        m, n = len(grid), len(grid[0])
        ...
```

| 网格输入格式 | 样例文本 | ACM 解析写法 |
|---|---|---|
| 带空格的数字矩阵 | `3 4`<br>`1 0 1 0`<br>`0 1 1 0`<br>`0 0 0 1` | `m, n = map(int, input().split())`<br>`grid = [list(map(int, input().split())) for _ in range(m)]` |
| **无空格**字符网格 | `3 3`<br>`110`<br>`101`<br>`001` | `m, n = map(int, input().split())`<br>`grid = [list(sys.stdin.readline().strip()) for _ in range(m)]` |
| 空格分隔字符网格 | `3 3`<br>`X O X`<br>`O X O`<br>`X X O` | `grid = [sys.stdin.readline().split() for _ in range(m)]` |
| 未知行数矩阵（到 EOF） | `1,2,3`<br>`4,5,6` | `[list(map(int, row.split(","))) for row in sys.stdin.read().splitlines() if row.strip()]` |
| 区间列表 | `[[1,3],[2,6],[8,10]]` 或 `1 3\n2 6\n8 10` | JSON 用 `json.loads(line)`；多行区间按每行 `map(int, line.split())` |

```python
# === ACM 完整示例：无固定行数的二维矩阵顺时针打印（先读入，再输出成行） ===
import sys


def solve() -> None:
    lines = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    if not lines:
        return
    m, n = map(int, lines[0].split())
    grid = [list(map(int, lines[i + 1].split())) for i in range(m)]
    # 输出矩阵时常见两种要求：
    # 1) 逐行空格分隔输出
    for row in grid:
        print(" ".join(map(str, row)))
    # 2) 若要求单行 JSON 二维数组（如 [[1,2],[3,4]]）：
    # print(json.dumps(grid, separators=(",", ":")))
```

---

## 6. 场景五：链表（ListNode 手动建链与序列化输出）

核心代码模式中判题机直接传入 `head: Optional[ListNode]`；**ACM 模式下标准输入只有文本（数组或数字串），你必须自己定义 `ListNode`、建链函数 `build_list` 和序列化函数 `dump_list`**。

```python
# === 核心代码模式（示例：LC 206 反转链表） ===
class Solution:
    def reverseList(self, head: Optional[ListNode]) -> Optional[ListNode]:
        prev, cur = None, head
        while cur:
            nxt = cur.next
            cur.next = prev
            prev = cur
            cur = nxt
        return prev
```

```python
# === ACM 模式完整可直接套用模板（支持空格数字 / JSON 数组 / 带环链表） ===
import json
import sys


class ListNode:
    def __init__(self, val: int = 0, next: "ListNode | None" = None) -> None:
        self.val = val
        self.next = next


def parse_int_list(raw: str) -> list[int]:
    s = raw.strip()
    if not s or s == "[]":
        return []
    if s.startswith("["):
        return json.loads(s)
    return list(map(int, s.split()))


def build_list(vals: list[int], pos: int = -1) -> ListNode | None:
    """将数组转为单链表；pos >= 0 时把尾节点连回下标 pos 构造环形链表。"""
    dummy = ListNode(0)
    cur = dummy
    nodes: list[ListNode] = []
    for x in vals:
        node = ListNode(x)
        cur.next = node
        cur = node
        nodes.append(node)
    if 0 <= pos < len(nodes):
        cur.next = nodes[pos]
    return dummy.next


def dump_list(head: ListNode | None) -> list[int]:
    out: list[int] = []
    cur = head
    while cur:
        out.append(cur.val)
        cur = cur.next
    return out


def reverse_list(head: ListNode | None) -> ListNode | None:
    prev, cur = None, head
    while cur:
        nxt = cur.next
        cur.next = prev
        prev = cur
        cur = nxt
    return prev


def solve() -> None:
    raw = sys.stdin.read().strip()
    head = build_list(parse_int_list(raw))
    ans_vals = dump_list(reverse_list(head))
    # 若题目要求输出 [5,4,3,2,1]：
    print(json.dumps(ans_vals, separators=(",", ":")))
    # 若题目要求空格输出 5 4 3 2 1（空链表打印空或 None 按题面定）：
    # print(" ".join(map(str, ans_vals)))


if __name__ == "__main__":
    solve()
```

---

## 7. 场景六：二叉树（层序数组 / 先序扩展 / 边表建树）

二叉树在 ACM 机考里有 **三种** 常见给法，建树前务必先看清输入样例属于哪一种：

| 输入表示 | 样例输入 | 建树逻辑要点 |
|---|---|---|
| 1. 层序数组（LeetCode 同款） | `[3,9,20,null,null,15,7]` 或 `3 9 20 null null 15 7` | 用 `collections.deque` 按层依次给 `left` / `right` 挂子节点 |
| 2. 先序扩展序列（牛客/华为高频） | `1 2 # # 3 4 # # 5 # #` 或 `1,2,#,#,3` | 迭代指针或递归读入，遇到 `#` / `-1` / `null` 返回 `None` |
| 3. 节点总数 + 父子边表（竞赛常见） | `3`<br>`1 2 3`（节点 `1` 左子 `2` 右子 `3`，`0` 表示空） | 用数组/字典存所有节点，按编号绑定 `left` 与 `right` |

### 核心代码模式 vs ACM 三种建树 & 输出完整模板

```python
# === 核心代码模式（示例：LC 102 二叉树层序遍历） ===
class Solution:
    def levelOrder(self, root: Optional[TreeNode]) -> List[List[int]]:
        ...
```

```python
# === ACM 模式：三种建树工具 + 层序序列化工具 ===
from collections import deque
import json
import sys


class TreeNode:
    def __init__(self, val: int = 0, left: "TreeNode | None" = None, right: "TreeNode | None" = None) -> None:
        self.val = val
        self.left = left
        self.right = right


# 方式 A：层序数组建树（支持 [3,9,20,null,null,15,7] 或 "3 9 20 null null 15 7"）
def build_tree_level(raw: str) -> TreeNode | None:
    s = raw.strip()
    if not s or s == "[]":
        return None
    if s.startswith("["):
        vals = json.loads(s)
    else:
        vals = [None if x.lower() in ("null", "none", "#", "-1") else int(x) for x in s.split()]
    if not vals or vals[0] is None:
        return None
    root = TreeNode(int(vals[0]))
    q = deque([root])
    i = 1
    while q and i < len(vals):
        node = q.popleft()
        if i < len(vals) and vals[i] is not None:
            node.left = TreeNode(int(vals[i]))
            q.append(node.left)
        i += 1
        if i < len(vals) and vals[i] is not None:
            node.right = TreeNode(int(vals[i]))
            q.append(node.right)
        i += 1
    return root


# 方式 B：先序扩展序列建树（如 "1 2 # # 3 4 # # 5 # #"）
def build_tree_preorder(tokens: list[str]) -> TreeNode | None:
    it = iter(tokens)

    def dfs() -> TreeNode | None:
        tok = next(it, "#")
        if tok in ("#", "null", "None", "-1"):
            return None
        node = TreeNode(int(tok))
        node.left = dfs()
        node.right = dfs()
        return node

    return dfs()


# 层序还原为数组（自动裁剪末尾多余的 None）
def dump_tree_level(root: TreeNode | None) -> list[int | None]:
    if not root:
        return []
    out: list[int | None] = []
    q = deque([root])
    while q:
        node = q.popleft()
        if node is None:
            out.append(None)
        else:
            out.append(node.val)
            q.append(node.left)
            q.append(node.right)
    while out and out[-1] is None:
        out.pop()
    return out


def solve() -> None:
    raw = sys.stdin.read().strip()
    root = build_tree_level(raw)
    res: list[list[int]] = []
    if root:
        q = deque([root])
        while q:
            level = []
            for _ in range(len(q)):
                cur = q.popleft()
                level.append(cur.val)
                if cur.left:
                    q.append(cur.left)
                if cur.right:
                    q.append(cur.right)
            res.append(level)
    print(json.dumps(res, separators=(",", ":")))


if __name__ == "__main__":
    solve()
```

---

## 8. 场景七：图与带权边（邻接表、有向/无向、0/1 偏移）

核心代码模式常给 `numCourses` 与 `prerequisites: List[List[int]]`（节点通常 `0 ~ n-1`）；ACM 机考则大多先给 `n m`（点数、边数），再给 `m` 行边 `(u, v)` 或 `(u, v, w)`，且节点编号可能是 **`1 ~ n`（1-indexed）**！

| 常见坑点 | 核心代码模式 | ACM 模式注意事项 |
|---|---|---|
| 编号起点 | 固定 `0 ~ n-1` | **注意题面是 `0 ~ n-1` 还是 `1 ~ n`**，`1 ~ n` 要开 `n + 1` 大小或读入后 `-1` |
| 有向 vs 无向 | 依赖题意（拓扑有向、岛屿无向） | 无向边务必同时加 `g[u].append(v)` 与 `g[v].append(u)` |
| 重边与自环 | 少数题有 | 拓扑/最短路读入时可用 `set` 去重或按最短路保留最小权值 |

```python
# === 核心代码模式（示例：LC 207 课程表 / 有向图拓扑排序） ===
from collections import deque


class Solution:
    def canFinish(self, numCourses: int, prerequisites: List[List[int]]) -> bool:
        g = [[] for _ in range(numCourses)]
        indeg = [0] * numCourses
        for a, b in prerequisites:
            g[b].append(a)
            indeg[a] += 1
        ...
```

```python
# === ACM 模式（标准 n m 边表 + 1-indexed 转 0-indexed + 带权边扩展示例） ===
from collections import deque
import sys


def can_finish_acm(n: int, edges: list[tuple[int, int]]) -> bool:
    g = [[] for _ in range(n)]
    indeg = [0] * n
    for u, v in edges:
        g[u].append(v)
        indeg[v] += 1
    q = deque(i for i in range(n) if indeg[i] == 0)
    visited = 0
    while q:
        cur = q.popleft()
        visited += 1
        for nxt in g[cur]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                q.append(nxt)
    return visited == n


def solve() -> None:
    tokens = sys.stdin.read().split()
    if not tokens:
        return
    it = iter(tokens)
    n, m = int(next(it)), int(next(it))
    edges: list[tuple[int, int]] = []
    for _ in range(m):
        # 若题目节点从 1 开始编号，这里读完直接减 1 对齐到 0 ~ n-1
        u = int(next(it)) - 1
        v = int(next(it)) - 1
        # 若为带权图：w = int(next(it)); g[u].append((v, w))
        edges.append((u, v))
    print("true" if can_finish_acm(n, edges) else "false")


if __name__ == "__main__":
    solve()
```

---

## 9. 场景八：设计类与操作指令流（LRU / 栈队列 / Trie）

设计题（如 LRU 缓存 LC 146、最小栈 LC 155、前缀树 LC 208）在核心代码模式只需要写一个 `class`；在 ACM 模式下，输入常见为**命令行指令流**或**双行 JSON 操作序列**。

```python
# === 核心代码模式（示例：LC 155 最小栈） ===
class MinStack:
    def __init__(self) -> None:
        self.stk: list[int] = []
        self.mins: list[int] = []

    def push(self, val: int) -> None:
        self.stk.append(val)
        self.mins.append(val if not self.mins else min(val, self.mins[-1]))

    def pop(self) -> None:
        self.stk.pop()
        self.mins.pop()

    def top(self) -> int:
        return self.stk[-1]

    def getMin(self) -> int:
        return self.mins[-1]
```

```python
# === ACM 模式（双写法：命令行指令流 + JSON 操作序列反射调度） ===
import json
import sys


def run_command_stream() -> None:
    """
    格式 A（华为/牛客常用命令行）：
    5
    push 3
    push 1
    getMin
    pop
    top
    """
    lines = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    if not lines:
        return
    q = int(lines[0])
    ms = MinStack()
    out: list[str] = []
    for line in lines[1 : 1 + q]:
        parts = line.split()
        op = parts[0]
        if op == "push":
            ms.push(int(parts[1]))
        elif op == "pop":
            ms.pop()
        elif op == "top":
            out.append(str(ms.top()))
        elif op == "getMin":
            out.append(str(ms.getMin()))
    if out:
        print("\n".join(out))


def run_json_ops() -> None:
    """
    格式 B（LeetCode 序列风格，本应用 ACM 考场直接可用）：
    ["MinStack","push","push","getMin","pop","top"]
    [[],[3],[1],[],[],[]]
    """
    lines = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    ops = json.loads(lines[0])
    args = json.loads(lines[1])
    obj = MinStack(*args[0])
    res: list[object] = [None]
    for op, arg in zip(ops[1:], args[1:]):
        res.append(getattr(obj, op)(*arg))
    print(json.dumps(res, separators=(",", ":")))
```

---

## 10. 输出格式大全与十大 ACM 踩坑排查表

很多时候思路全对却拿到 WA（Wrong Answer）或 PE（Presentation Error），根源往往在输出格式细节：

### 常见输出格式对照

| 输出需求 | 错误写法 | 正确写法 |
|---|---|---|
| 一维列表空格输出 | `print(ans)`（带中括号和逗号） | `print(" ".join(map(str, ans)))` |
| 紧凑 JSON 列表 | `print(ans)` 或 `json.dumps(ans)`（Python 默认带空格 `[0, 1]`） | `print(json.dumps(ans, separators=(",", ":")))` |
| 布尔值 | 盲目 `print(True)` | 看清样例：`true` / `false`、`YES` / `NO` 还是 `1` / `0` |
| 浮点固定两位小数 | `print(round(x, 2))`（`1.5` 不会补成 `1.50`） | `print(f"{x:.2f}")` |
| 极多行输出超时 | 循环里写 `10^5` 次 `print(...)` | `sys.stdout.write("\n".join(out) + "\n")` |
| 无解 / 空结果 | 直接什么都不输出 | 确认题面无解时是否要输出 `-1`、`[]`、`""` 或 `"null"` |
| 字符串结果集合 | 直接输出无序 `set` | 题目要求按字典序或升序输出时，记得 `sorted(...)` |

### 十大高频踩坑自检表

1. **只切一次 `split()` 却没考虑空格数量**：`line.split(" ")` 在遇到连续两个空格时会切出 `""`；默认切空白用不带参数的 `line.split()`。
2. **用 `input()` 忘记处理多组末尾 EOF**：使用 `sys.stdin` 迭代或统一 `sys.stdin.read()`，避免最后一组报错 `EOFError`。
3. **`readline()` 忘记去掉 `\r\n`**：Windows 换行带 `\r`，用 `line.rstrip("\r\n")`，别只写 `[:-1]`。
4. **误用 `strip()` 删掉有效空格**：带首尾空格字符串题务必改用 `rstrip("\r\n")`。
5. **全局变量跨组污染**：多组数据下把 `vis`、`memo`、`ans`、队列写在了函数外而忘记每组重置。
6. **递归深度不够触发 RE**：Python 默认栈深 `1000`，树/DFS/回溯/记忆化搜索开头加上 `sys.setrecursionlimit(10**6)`。
7. **图节点 1-indexed 未对齐**：输入给 `1 ~ n` 却直接写 `for i in range(n)` 或未将 `u, v` 减 1。
8. **`float("inf")` 或大数字拼接字符串忘记 `str()`**：`" ".join(ans)` 会报 `TypeError`，一定要 `" ".join(map(str, ans))`。
9. **排序输出多行时漏掉空行/多余空行**：先收集到 `out: list[str]`，最后一次性输出，严格对照样例行数。
10. **修改入参列表导致引用串行**：多组或调试需要保留原数组时先 `nums.copy()` 或切片 `nums[:]`。

---

## 11. 三步转换心法与本应用「测试 → ACM」专项训练打卡

任何一道核心代码题，都可以在 30 秒内用**三步法**改写为 ACM 代码：

1. **看样例定读取法**：纯数字/数组用 `sys.stdin.read().split()`（或逐行 `json.loads`），带空格整行句子用 `sys.stdin.readline().rstrip("\r\n")`。
2. **核心函数零改动**：在 `def solve_core(...):` 里写与 `class Solution` 完全相同的算法逻辑（链表/树题先粘入 `build_list` 或 `build_tree`）。
3. **对齐样例定输出**：逐字检查样例输出是空格分隔、紧凑列表、小写 `true`/`false`，还是固定小数位。

> 本应用现已内置 **ACM 执行沙盒**：点击左侧导航「**测试**」，可直接开一局「**华为机考模拟（ACM 模式）**」，或者在「创建考试本」中把答题方式切换为「**ACM 模式（stdin/stdout）**」，直接在浏览器里用 `sys.stdin` 与 `print` 实时跑通测例。

### 自我训练打卡 4 题（点击展开标准 ACM 参考解）

#### 练习 1 · 未知组数换行求和（EOF 多组输入）

- **输入**：若干行，每行包含不定个整数（可能有空行）
- **输出**：对每行非空输入，输出该行整数之和；若为全零行也正常求和输出 `0`

<details>
<summary>查看参考代码</summary>

```python
import sys


def main() -> None:
    out: list[str] = []
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        out.append(str(sum(map(int, line.split()))))
    if out:
        sys.stdout.write("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
```

</details>

#### 练习 2 · 带空格文本 + 键值指令混合解析（华为工程模拟）

- **输入**：第一行为整数 `n`；接下来 `n` 行每行格式为 `事件名:耗时(ms):备注文本`（备注文本中可能含空格与冒号）
- **输出**：按耗时从高到低输出所有事件名，耗时相同时按事件名字典序升序

<details>
<summary>查看参考代码</summary>

```python
import sys


def main() -> None:
    first = sys.stdin.readline()
    if not first:
        return
    n = int(first.strip())
    items: list[tuple[int, str]] = []
    for _ in range(n):
        line = sys.stdin.readline().rstrip("\r\n")
        name, ms_str, _note = line.split(":", 2)
        items.append((-int(ms_str), name))
    items.sort()
    print("\n".join(name for _, name in items))


if __name__ == "__main__":
    main()
```

</details>

#### 练习 3 · 网格孤岛面积（无空格字符矩阵）

- **输入**：第一行 `m n`，接下来 `m` 行每行 `n` 个连在一起的 `0`/`1` 字符（无空格）
- **输出**：最大连通 `1` 区域的大小（4 方向连通）

<details>
<summary>查看参考代码</summary>

```python
from collections import deque
import sys


def main() -> None:
    first = sys.stdin.readline()
    if not first:
        return
    m, n = map(int, first.split())
    grid = [list(sys.stdin.readline().strip()) for _ in range(m)]
    best = 0
    for r in range(m):
        for c in range(n):
            if grid[r][c] != "1":
                continue
            grid[r][c] = "0"
            q = deque([(r, c)])
            area = 0
            while q:
                cr, cc = q.popleft()
                area += 1
                for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nr, nc = cr + dr, cc + dc
                    if 0 <= nr < m and 0 <= nc < n and grid[nr][nc] == "1":
                        grid[nr][nc] = "0"
                        q.append((nr, nc))
            best = max(best, area)
    print(best)


if __name__ == "__main__":
    main()
```

</details>

#### 练习 4 · 合并两个有序链表（自定义建链 + 序列化）

- **输入**：两行，每行是一组有序整数（如 `[1,2,4]` 与 `[1,3,4]`，或空数组 `[]`）
- **输出**：合并后的有序链表，按紧凑 JSON 数组打印（如 `[1,1,2,3,4,4]`）

<details>
<summary>查看参考代码</summary>

```python
import json
import sys


class ListNode:
    def __init__(self, val: int = 0, next: "ListNode | None" = None) -> None:
        self.val = val
        self.next = next


def build_list(vals: list[int]) -> ListNode | None:
    dummy = ListNode(0)
    cur = dummy
    for x in vals:
        cur.next = ListNode(x)
        cur = cur.next
    return dummy.next


def main() -> None:
    lines = [line.strip() for line in sys.stdin.read().splitlines() if line.strip()]
    a = json.loads(lines[0]) if len(lines) > 0 else []
    b = json.loads(lines[1]) if len(lines) > 1 else []
    l1, l2 = build_list(a), build_list(b)
    dummy = cur = ListNode(0)
    while l1 and l2:
        if l1.val <= l2.val:
            cur.next, l1 = l1, l1.next
        else:
            cur.next, l2 = l2, l2.next
        cur = cur.next
    cur.next = l1 or l2
    out = []
    p = dummy.next
    while p:
        out.append(p.val)
        p = p.next
    print(json.dumps(out, separators=(",", ":")))


if __name__ == "__main__":
    main()
```

</details>
