# 39 缓存与版本化基础设施

> 覆盖：文本 LRU 缓存、通用版本管理器
> 原型依据：`proto:src/app/cache.ts`（27 行）、`proto:src/app/versions.ts`

## 1. 采用什么设计

**两个小而通用的基础设施：按字符数限额的 LRU 缓存、按 revision 递增的版本管理器。**

```
TextCache
  ├─ 按 UTF-16 码元总量限额（非条目数）
  ├─ 插入即最新（Map 顺序即 LRU 顺序）
  └─ 用途：资源分页快照、来源链接解析

Versions<K>
  ├─ 递增 revision + 前驱链
  ├─ 保存 → 新版本
  └─ 用途：提示词版本、设置版本
```

## 2. 采用什么方案：TextCache（按字符数限额的 LRU）

### 2.1 完整实现（27 行）

```ts
export class TextCache {
  private readonly texts = new Map<string, string>()
  private size = 0
  constructor(private readonly limit: number) {}

  get(key: string): string | undefined {
    const text = this.texts.get(key)
    if (text !== undefined) { this.texts.delete(key); this.texts.set(key, text) }  // 提升为最新
    return text
  }

  set(key: string, text: string): void {
    this.size -= this.texts.get(key)?.length ?? 0   // 若已存在，先减旧长度
    this.texts.delete(key)                          // 删除以重插（保证顺序）
    this.texts.set(key, text)
    this.size += text.length
    for (const [oldest, value] of this.texts) {
      if (this.size <= this.limit || oldest === key) break   // 不淘汰刚插入的
      this.texts.delete(oldest)
      this.size -= value.length
    }
  }

  entries(): IterableIterator<[string, string]> { return this.texts.entries() }
}
```

出处：`proto:src/app/cache.ts`。

### 2.2 三个关键实现细节

#### ① 用 Map 的插入顺序表达 LRU

```ts
// get 时：删除后重插 → 移到末尾
this.texts.delete(key); this.texts.set(key, text)
```

Map 保持插入顺序。`delete + set` 让该键移动到末尾（最近使用）。**淘汰时从头删**（最少使用）。

**为什么不用双向链表**：Map 的 `delete`+`set` 是 O(1)，天然实现 LRU，代码量只有链表实现的 1/5。

#### ② 限额按字符数而非条目数

```ts
private size = 0              // 累计 UTF-16 码元数
for (const [oldest, value] of this.texts) {
  if (this.size <= this.limit || oldest === key) break
  ...
}
```

**为什么按字符数**：条目大小差异巨大（一条消息 20 字 vs 一份 PR 描述 5000 字）。按条目数限额会导致：缓存 100 条短消息（无用）或 3 条长文档（太少）。

按字符数后，容量与实际内存占用挂钩。

#### ③ 不淘汰刚插入的

```ts
if (this.size <= this.limit || oldest === key) break
```

如果单条内容就超过限额，淘汰循环会一路删到只剩它自己，然后因 `oldest === key` 停止。

**为什么**：至少保留最近插入的一条，避免「插入即被删」的异常。

### 2.3 两个实例的用途

```ts
// Runtime 内
private readonly sourceLinks = new TextCache(200_000)   // 来源链接解析
```

出处：`proto:src/app/runtime.ts#L77`。

| 实例 | 限额 | 用途 |
|---|---|---|
| `sourceLinks` | 200 KB | 缓存 Feishu 消息链接解析（搜索与卡片复用） |
| 资源快照缓存 | 另一实例 | `orchestrator_read` 的分页快照，避免重复查询 |

**为什么分实例**：两类内容的访问模式不同，混在一起会互相淘汰。

## 3. Versions：通用版本管理器

### 3.1 职责

```
保存 → 生成新 revision（= 前一个 + 1）
     → 记录 predecessor
     → 记录 at / origin
读取 → current / version(n) / history
```

出处：`proto:src/app/versions.ts`。

### 3.2 两处使用

| 使用方 | 版本内容 |
|---|---|
| `Prompts` | 提示词完整配置（团队段 + 内置覆盖 + 技能） |
| `Settings` | 设置块（Policy / Eval / Execution / Source 分片） |

**为什么共用**：两者的语义完全一致——「不可变快照 + 递增版本 + 前驱链」。抽象成通用组件后，两边共享测试与逻辑。

### 3.3 与 TextCache 的对比

| 维度 | TextCache | Versions |
|---|---|---|
| 目的 | 加速读取 | 保存历史 |
| 淘汰 | LRU（会丢） | 不淘汰（保留全部） |
| 持久化 | 内存 | 落库 |
| 用途 | 派生数据 | 权威数据 |

**关键区分**：缓存可以丢（丢了重算）；版本不能丢（丢了无法追溯）。

## 4. 为什么这样设计

### 4.1 为什么缓存要按字节而非条目

见 2.2 ②。核心：内存占用与实际内容挂钩。

### 4.2 为什么用 Map 而非自己实现链表

`Map` 的插入顺序 + `delete`/`set` 完成 O(1) 的「提升为最新」。自实现双向链表需要：

- 节点结构
- prev/next 指针维护
- 额外的 Map 存 key→node

约 80 行代码，且容易出指针错误。用 Map 只要 27 行。

### 4.3 为什么版本管理器要通用

提示词与设置的版本语义完全一致。抽象后：

- 一套测试覆盖两处
- 新增第三类版本化对象（如 Policy 历史）时零成本
- 避免两处实现漂移

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 代码极简 | TextCache 仅 27 行 |
| 内存可控 | 按字符数限额 |
| O(1) LRU | Map 顺序技巧 |
| 不误删新内容 | 保留刚插入的 |
| 版本可复用 | 一套逻辑服务两处 |
| 职责清晰 | 缓存可丢，版本不可丢 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `TextCache` | 无（可能有零散 Map 缓存） | **新增**，用于资源快照与链接解析 |
| 按字符数限额 | 无 | **新增** |
| `Versions` 通用版本器 | omp 搬运已实现提示词版本化 | **复用并泛化** |
| 实例分离 | 无 | **新增** |

**Yuna 可复用**：project_memory 记录 omp 搬运已实现提示词版本化（`Prompts` 域）。可参考其实现，抽取为通用 `Versions` 组件，供设置域共用。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| LRU 实现 | Map 顺序技巧 | 双向链表 | 27 行 vs 80 行，无指针错误 |
| 限额单位 | 字符数 | 条目数 | 与实际内存挂钩 |
| 单条超限 | 保留 | 丢弃 | 避免「插入即删」 |
| 缓存实例 | 按用途分离 | 单一实例 | 避免互相淘汰 |
| 版本管理器 | 通用组件 | 各域各写 | 语义一致，避免漂移 |
