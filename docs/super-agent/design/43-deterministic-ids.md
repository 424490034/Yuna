# 43 确定性 ID 派生

> 覆盖：幂等的基础设施——同样输入必得同样 id
> 原型依据：`proto:src/core/ids.ts`（全文 5 行）

## 1. 采用什么设计

**一个 5 行函数，是整个系统幂等性的基石。**

```ts
/** Stable content-derived identifiers; equal inputs always produce the same id. */
import { createHash } from 'node:crypto'

export function key(...values: string[]): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 32)
}
```

出处：`proto:src/core/ids.ts`。

## 2. 采用什么方案

### 2.1 三个设计选择

| 选择 | 值 | 理由 |
|---|---|---|
| 哈希算法 | SHA-256 | 抗碰撞、Node 内置、无依赖 |
| 输入编码 | `JSON.stringify(values)` | 保留数组结构（`['a','b']` ≠ `'ab'`） |
| 输出长度 | 前 32 位十六进制（128 bit） | 足够唯一，长度可控 |

### 2.2 全系统的 ID 派生点

| 对象 | 派生方式 |
|---|---|
| Trigger id | `key('trigger', sourceId, objectId, ...)` |
| Input id | `key('input', ticketId, 'trigger', triggerId)` |
| 通知 receipt | `key('receipt', randomUUID())` |
| masterId | `orchestrator-${key(machine.stateDir)}` |

出处：`proto:src/core/intake.ts#L50`、`proto:src/app/notices.ts#L39`、`proto:src/app/runtime.ts#L104`。

### 2.3 两个 ID 类型的对比

| 类型 | 用途 | 生成方式 | 幂等 |
|---|---|---|---|
| **确定性 id** | Trigger / Input | `key(...)` | ✅ 同输入同 id |
| **唯一 id** | 通知 receipt | `key('receipt', randomUUID())` | ❌ 每次不同 |

**为什么通知要唯一**：「工单 A 结束」重复发生两次（理论上不可能，但若发生）应各投递一次。如果用确定性 id 会合并。

### 2.4 `masterId` 用 stateDir 派生

```ts
const masterId = store.get(KV.runtime.masterId) ?? `orchestrator-${key(machine.stateDir)}`
store.set(KV.runtime.masterId, masterId)
```

出处：`proto:src/app/runtime.ts#L104-L105`。

**双重策略**：优先读已存值，缺失才派生并落库。

**为什么**：如果 stateDir 被移动（路径变化），派生的 id 会变。落库后保持稳定。

## 3. 为什么这样设计

### 3.1 为什么幂等必须靠 id 而非去重表

| 方案 | 问题 |
|---|---|
| 去重表 + TTL | 需维护窗口；窗口边界总有漏洞；TTL 到期后重放会重复 |
| **确定性 id** | 零维护；窗口无限；任何时刻重放都幂等 |

### 3.2 为什么用 JSON.stringify 而非字符串拼接

```ts
// 危险：拼接
key('a', 'bc')   === key('ab', 'c')   // 都是 "abc"

// 安全：JSON
key('a', 'bc')   → '["a","bc"]'
key('ab', 'c')   → '["ab","c"]'       // 不同
```

**边界歧义**是拼接的经典缺陷。JSON 保留结构，消除歧义。

### 3.3 为什么 32 位足够

128 bit 的空间，即使有 10 亿个对象，碰撞概率约 `10^-19`。对单实例系统绰绰有余。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 幂等零维护 | 无需去重表与 TTL |
| 无边界歧义 | JSON 编码保留结构 |
| 可复算 | 重启后同输入得同 id |
| 极简 | 5 行，无依赖 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `key()` 派生 | 无统一实现 | **新增** `superagent/idsCore.ts` |
| Trigger 幂等 id | 渠道有 8 秒去重（非幂等） | **改造**：改为确定性 id |
| Input id | 无 | **新增** |

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 幂等实现 | 确定性 id | 去重表 + TTL | 零维护、无窗口漏洞 |
| 输入编码 | JSON | 字符串拼接 | 消除边界歧义 |
| 哈希长度 | 128 bit | 全 256 bit | 长度可控，碰撞率足够低 |
| 通知 id | UUID 派生（唯一） | 确定性 | 每次都应投递 |
