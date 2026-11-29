# 46 CLI 传输与错误脱敏

> 覆盖：CLI 子进程封装、错误分类、脱敏
> 原型依据：`proto:src/infra/commands.ts`

## 1. 采用什么设计

**所有外部 CLI 调用（gh / lark-cli / git）走同一层封装：90 秒超时、错误结构化、绝不回显参数。**

```ts
const TIMEOUT_MS = 90_000

export class CliError extends Error {
  constructor(message: string, readonly code?: number, readonly exitCode?: number) { super(message) }
}
```

出处：`proto:src/infra/commands.ts#L9-L16`。

## 2. 采用什么方案

### 2.1 三层错误提取

```ts
export function commandError(error: unknown, program = 'command'): Error {
  if (error instanceof Error && error.name === 'AbortError') return error
  const exitCode = ...

  // ① 优先解析 stderr 里的 JSON
  if (typeof error.stderr === 'string') {
    const stderr = error.stderr.trim()
    let parsed
    try { parsed = JSON.parse(stderr.slice(stderr.indexOf('{'))) } catch { }
    const code = parsed?.error?.code
    if (parsed?.error?.message) return new CliError(`${parsed.error.message}${code ? ` (${code})` : ''}`, code, exitCode)
    // ② stderr 非 JSON：保留文本 + 提取 HTTP 码
    if (stderr) return new CliError(stderr.slice(0, 2000), Number(/\bHTTP (\d{3})\b/.exec(stderr)?.[1]) || undefined, exitCode)
  }

  // ③ 兜底：只说程序名与终止原因
  return new CliError(`${basename(program)} ${ended(error)}`, undefined, exitCode)
}
```

出处：`proto:src/infra/commands.ts#L18-L32`。

**三层优先级**：

| 层 | 条件 | 产出 |
|---|---|---|
| ① | stderr 是 JSON 且含 `error.message` | 结构化消息 + code |
| ② | stderr 是文本 | 截断文本 + 从 `HTTP 404` 提取码 |
| ③ | 无 stderr | `gh exited with code 1` 这类通用描述 |

**为什么这样分层**：不同 CLI 的错误格式不同。JSON 优先，文本次之，兜底最后。

### 2.2 绝不回显 argv（脱敏）

```ts
/** Extracts a sanitized error from a failed subprocess **without echoing argv, which may contain message text**. */
```

出处：`proto:src/infra/commands.ts#L17`。

**为什么 argv 危险**：

```
gh issue comment 123 --body "修复了登录问题"
                                    ↑ argv 含用户消息正文
```

如果错误信息里回显完整命令，会把**用户消息正文**写进日志/面板/健康项。这是隐私泄漏。

**实现**：错误信息只包含 `basename(program)` 与终止原因，不含参数。

```ts
function ended(error: unknown): string {
  if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'printed more output than it may'
  if (killed && signal === 'SIGTERM') return `timed out after ${TIMEOUT_MS / 1000} s`
  if (signal) return `was stopped by ${signal}`
  if (typeof code === 'number') return `exited with code ${code}`
  ...
}
```

出处：`proto:src/infra/commands.ts#L33-L41`。

**输出示例**：`gh exited with code 1`、`gh timed out after 90 s`、`lark-cli was stopped by SIGINT`。

### 2.3 特殊错误码的转译

```ts
/** Rewrites Feishu error 232011 (bot not in chat) with remediation instructions. */
function membership(error: unknown): unknown { ... }
```

出处：`proto:src/infra/commands.ts#L49-L50`。

**含义**：某些错误码有明确的原因与修复方式，转译成人能看懂的话。

**例**：Feishu 232011 = 机器人不在群里 → 「请把机器人拉进群」。

### 2.4 数组解析容错

```ts
export interface Tally { skipped: number }

/** Parses array elements against a schema, skipping invalid items and incrementing `tally.skipped`. */
export function validItems<T>(item: z.ZodType<T>, list: readonly unknown[], tally?: Tally): T[] {
  const items = list.flatMap(value => {
    const parsed = item.safeParse(value)
    return parsed.success ? [parsed.data] : []
  })
  if (tally) tally.skipped += list.length - items.length
  return items
}
```

出处：`proto:src/infra/commands.ts#L42-L48`。

**行为**：逐个校验，跳过不合法的，记录跳过数量。

**为什么**：远端 API 可能返回部分格式变化的数据（如新增字段、类型变化）。一条坏数据不应导致整批失败。

对应原型文档（`proto:docs/003-execution.md#Source failure`）：

> A malformed item in a GitHub list or a Feishu page is skipped, and the Source's state counts it.

### 2.5 90 秒超时

```ts
const TIMEOUT_MS = 90_000
```

出处：`proto:src/infra/commands.ts#L9`。

**为什么 90 秒**：CLI 调用（gh / lark-cli）通常是网络请求，正常在几秒内。90 秒足够覆盖慢网络，又能防止进程永久挂起。

### 2.6 AbortError 透传

```ts
if (error instanceof Error && error.name === 'AbortError') return error
```

出处：`proto:src/infra/commands.ts#L19`。

**为什么**：AbortError 是主动取消，不是失败。透传原始错误让调用方能区分「被取消」与「真失败」。

## 3. 为什么这样设计

### 3.1 为什么统一封装而非各处直接 execFile

各处直接调用会导致：

- 超时设置不一致
- 错误格式五花八门
- 有的地方忘了脱敏

统一封装后，这些保证只需实现一次。

### 3.2 为什么脱敏如此关键

见 2.2。核心：**argv 可能含用户消息正文**。

这条与项目规则「开源脱敏」「Never 硬编码敏感信息」同源。

### 3.3 为什么数组要容错

见 2.4。核心：远端数据可能部分变质，一条坏数据不应毁掉整批。

### 3.4 为什么超时 90 秒

短了会误杀慢请求；长了会积累僵尸进程。90 秒是「网络请求上限」的合理值。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 隐私安全 | 不回显 argv |
| 错误可读 | 三层提取，结构化优先 |
| 可诊断 | 保留 HTTP 码与原始 stderr |
| 批次容错 | 单条坏数据跳过 |
| 不挂起 | 90 秒超时 |
| 可区分取消 | AbortError 透传 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 统一 CLI 封装 | 有 `runMise` / shell-out | **改造**：加统一错误分类 |
| 错误脱敏 | 部分实现 | **新增** 明确禁止回显 argv |
| 90 秒超时 | 有超时配置 | **复用** |
| 数组容错 `validItems` | 无 | **新增** |
| 错误码转译 | 无 | **新增** |

**Yuna 特别提醒**：project_memory 记录「run_command 工具输出超过 100KB 阈值时必须将完整输出落盘至 `.yuna/shell-output/cmd-*.log`」——说明 Yuna 已有大输出的处理。新的 CLI 封装应复用这个落盘机制，而不是截断丢弃。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 错误信息 | 不回显 argv | 完整命令 | 防隐私泄漏 |
| 错误提取 | 三层渐进 | 单一格式 | 各 CLI 格式不同 |
| 坏数据 | 跳过并计数 | 整批失败 | 一条坏数据不毁一批 |
| 超时 | 90 秒 | 更长/更短 | 覆盖慢网络，防挂起 |
| 取消 | 透传 AbortError | 当失败 | 语义不同 |
