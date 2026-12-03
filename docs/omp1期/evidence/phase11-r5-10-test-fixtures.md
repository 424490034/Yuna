# 第十一期第五轮 R5-10：测试夹具 / mock / 环境具体设计（只读）

> 性质：**只读**。本轮只写本文件，未改业务代码、未改上游、未提交、未运行 pnpm/jest/tsc。
> 上游：`D:\code\oh-my-pi`（基线 v19.2.1，目标 v19.4.0；19.4.1 未发布，不采用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 19.2.1）。
> 承接：`phase11-r4-03-net-new-tests.md` 第 5 节「测试设施缺口」。
> 目的：把 R4-03 的设施缺口落成**可直接实施的夹具设计**（路径、TypeScript 接口、生命周期、端口、超时、清理、Jest 配置），并给出最小用例意图。

---

## 1. 结论摘要

1. **R4-03 的缺口已部分被下游既有设施填平**，本轮先纠正事实，避免重复造轮子：
   - 假 MCP **HTTP/SSE** 服务器已存在：`mcp/host/__tests__/helpers/remoteMcpServer.ts`（modern / legacy-http / legacy-sse，含 `failNext` / `malformedNext` / `dropStreams`）。
   - 假 MCP **stdio** 已有 3 个 `.mjs` 夹具（modern / legacy / E12）。
   - OAuth 回调服务器在 **MCP 域**已有生产实现 `mcp/oauth/callback.ts`（127.0.0.1、state 校验、超时）。
   - 假 provider 流已有 `testing/fakeProviderStream.ts`；临时 git / SFTP / DAP 已有共享夹具。
2. 真正的净新增缺口是：**统一的 Mock 工具箱**——stdio 子进程的可编程运行器、Provider 级 OAuth 回调测试台、临时 SQLite 真实文件夹具、确定性 tokenizer mock，以及 node/jsdom 边界规范。
3. 本轮设计 **5 个夹具模块（+1 个 stdio 子进程脚本）**，全部落在既有 `testing/` 或新增 `testing/` 目录，不落在 `__tests__` 内，避免被 Jest 的 `**/__tests__/**/*.[jt]s?(x)` 误当成测试文件。
4. **Jest 配置无需强制改动**：node 环境用文件头 `@jest-environment node` 覆盖（下游 736 个测试已这么做），超时用逐用例第三参数（既有 `}, 20_000)` 约定），不引入 `globalSetup/teardown`。
5. 全部夹具**只绑 `127.0.0.1`、端口传 0 随机分配**，禁止外网、禁止真实凭证、禁止 `localhost` 域名。

---

## 2. 现有测试基础设施证据

### 2.1 Jest 配置事实（`package.json`）

| 项 | 证据 | 含义 |
|---|---|---|
| 配置位置 | `package.json:198` `"jest": {` | 无独立 `jest.config.*` 生效（`tests/rest/jest.config.cjs` 仅 REST 子集） |
| 默认环境 | `package.json:243` `testEnvironment: ./.erb/scripts/jest-custom-environment.cjs` | 自定义 jsdom 环境（`jest-custom-environment.cjs:25` 复用 `jest-environment-jsdom`） |
| 环境 URL | `package.json:244-245` `url: http://localhost/` | 仅 jsdom 内部默认 URL，不代表业务访问 |
| setupFiles | `package.json:236-239` `check-build-exists.ts` + `jest-polyfills.cjs` | 测试态跳过构建检查（`check-build-exists.ts:6`）；补齐 `TransformStream/TextDecoder/setImmediate/structuredClone`（`jest-polyfills.cjs:9-11`） |
| setupFilesAfterEnv | `package.json:240-242` `src/renderer/setupTests.ts` | 全局只做 UI 侧 mock（axios-hooks/ResizeObserver），见 `setupTests.ts:9-28` |
| 忽略目录 | `package.json:250-260`，含 `__tests__/helpers/`（第 254 行） | `.ts` helper 必须放 `__tests__/helpers/` 才不被当测试收集 |
| transform | `package.json:262-269` ts-jest + `tsconfig.test.json` | 编译到 **CommonJS**；`.ts` 夹具内不能用 `import.meta`/顶层 await |
| 超时 | 未配置 `testTimeout` | Jest 默认 5000ms；既有网络/子进程用例逐条写第三参数，如 `mcp/__tests__/e12ExtensionAcceptance.test.ts:77` `}, 20_000);` |
| globalSetup/teardown | 未配置 | 现状无全局钩子 |

### 2.2 已可复用的夹具（不要重造）

| 设施 | 路径:行 | 能力 | 可复用点 |
|---|---|---|---|
| 假 provider 流 | `testing/fakeProviderStream.ts:11/65/76/131` | `FakeProviderRequest`、`sseFrame`、`buildSseText`、`createScriptedFetch` | 压缩/重试/折叠的会话级 SSE |
| 临时 git 仓库 | `testing/tempGitRepo.ts:15/23/63` | `createTempGitRepo`、固定提交时间 | 插件依赖、恢复、工具类测试 |
| 假 SFTP | `testing/fakeSftpClient.ts:105` | 以临时目录模拟远端 | 文件类工具 |
| 假 DAP | `testing/fakeDapAdapter.ts`（`writeFakeDapAdapter`，写 `.js` 后 `process.execPath` 拉起） | stdio/socket 子进程夹具范式 | **stdio 子进程夹具的现成模板** |
| 假 MCP HTTP/SSE | `mcp/host/__tests__/helpers/remoteMcpServer.ts:8` `RemoteServerMode`；`:67` `startRemoteMcpServer`；`:317` `server.listen(0,'127.0.0.1')`；`:324-332` `failNext/malformedNext/dropStreams` | modern / legacy-http / legacy-sse、鉴权 401、强制状态码、非 JSON、断流 | **MCP HTTP/SSE 夹具主体** |
| 假 MCP stdio | `mcp/host/__tests__/fixtures/modernStdioServer.mjs`、`legacyStdioServer.mjs`；`mcp/__tests__/fixtures/e12StdioServer.mjs:16/31` | modern `server/discover` / legacy `initialize` / SDK echo | **stdio 子进程脚本** |
| MCP OAuth 回调 | `mcp/oauth/callback.ts:57` state 校验、`:86` `listen(port,'127.0.0.1')`、`:103` `waitForAuthCode(timeoutMs)`、`:128` `getCallbackUrl` | 回调服务器实现 | **OAuth 测试台的行为基准** |
| 临时目录清理范式 | `testing/__tests__/fakeSftpClient.test.ts:14-16` `rmSync(..., maxRetries:3, retryDelay:50)`；`testing/__tests__/fakeDapAdapter.test.ts:13-22` 重试删除 | Windows 文件锁重试 | SQLite/临时目录清理 |
| node 环境用法 | `mcp/host/__tests__/remoteHost.test.ts:2` `@jest-environment node`；全仓 736 个测试同款 | 覆盖默认 jsdom | 网络/子进程/SQLite |

### 2.3 事实纠正（与 R4-03 表述不一致处）

- R4-03 称「假 MCP 服务器 ❌ 无共享 helper」：**不准确**。HTTP/SSE 共享 helper 与 stdio `.mjs` 已存在（提交于 2026-11-22），只是**未被提升到跨轨道共享目录**，且 stdio 缺「可编程驱动 + 错误注入」。
- R4-03 称「SQLite 现有仅浅测」：**准确**，且下游存在 `jest.mock('better-sqlite3')` 反模式（`ai/tools/repository/__tests__/knowledge-flow.test.ts:20`、`jobLifecycle.test.ts:48`），schema/BUSY 测试必须换真实临时文件。
- R4-03 要求「错误同时断言 `code` 与 `errno`（Bun 261/517/773）」：下游是 **better-sqlite3**，其 `SqliteError` 只暴露字符串 `code`（见 `node_modules/.../better-sqlite3/lib/sqlite-error.js`，仅 `this.code`），**不含 `errno`**。因此夹具需自带「字符串 code ↔ SQLite 扩展码」映射表补足断言。

---

## 3. 夹具设计（逐项）

> 路径约定：
> - 共享夹具放 `src/main/utils/aiRuntime/testing/`（非 `__tests__`，Jest 不收集）。
> - 子进程脚本放 `testing/fixtures/*.mjs`（`[jt]s` 不匹配 `.mjs`，不收集）。
> - 夹具自测放同级 `testing/__tests__/*.test.ts`。
> - SQLite 夹具放 `src/main/utils/sqlite3/testing/`（该目录当前不存在，需新建）。

### 3.1 F1：假 MCP HTTP/SSE 服务器（提升为跨轨道共享）

- **文件路径**
  - 主体：`src/main/utils/aiRuntime/testing/fakeMcpHttpServer.ts`
  - 迁移来源：`mcp/host/__tests__/helpers/remoteMcpServer.ts`（保留同名薄 re-export 以兼容现有 import）
  - 自测：`src/main/utils/aiRuntime/testing/__tests__/fakeMcpHttpServer.test.ts`
- **职责**：在 `127.0.0.1` 随机端口起真实 `node:http` 服务器，模拟 MCP Streamable HTTP（modern）与旧式 HTTP/SSE；记录有序请求序列，支持鉴权、强制错误、非 JSON、断流。
- **为什么不直接用 `remoteMcpServer.ts`**：它位于 `host/__tests__/helpers/`，跨轨道 `mcp/dataPlane`、`mcp/__tests__` 引用相对路径脆弱；且缺「按序 `seen` 日志」用于 T8 握手顺序断言。
- **接口签名（禁止 any）**

```ts
/** 传输/时代模式，沿用现有命名 */
export type FakeMcpMode = 'modern' | 'legacy-http' | 'legacy-sse';

/** 可注入失败 */
export type FakeMcpFailure =
  | { kind: 'http-status'; method?: string; status: number; body?: string }
  | { kind: 'malformed-json'; method?: string }
  | { kind: 'json-rpc-error'; method: string; code: number; message: string }
  | { kind: 'drop-stream' }
  | { kind: 'close-connection' };

/** 有序请求记录（stdio 的 headers 为空对象） */
export interface FakeMcpSeen {
  readonly method: string;
  readonly httpMethod: 'GET' | 'POST';
  readonly id: string | number | null;
  readonly params: Readonly<Record<string, unknown>>;
  readonly headers: Readonly<Record<string, string>>;
}

/** 夹具统计 */
export interface FakeMcpStats {
  initialize: number;
  discover: number;
  list: number;
  call: number;
  requests: number;
  authFailures: number;
  streams: number;
}

export interface FakeMcpHttpOptions {
  mode: FakeMcpMode;
  /** 非空时要求 Authorization: Bearer <token>；仅测试假值 */
  token?: string;
  /** 工具清单，缺省 echo/stats/notify/unavailable */
  tools?: readonly { name: string; description: string; inputSchema: Record<string, unknown> }[];
  /** 启动即挂载的失败注入队列 */
  failures?: readonly FakeMcpFailure[];
}

export interface FakeMcpHttpServer {
  /** modern/legacy-http: http://127.0.0.1:<port>/mcp；legacy-sse: .../sse */
  readonly url: string;
  readonly port: number;
  readonly stats: FakeMcpStats;
  readonly seen: readonly FakeMcpSeen[];
  /** 下一次指定 method 注入失败 */
  failNext(failure: FakeMcpFailure): void;
  /** 向所有活动 SSE 流广播一条 JSON-RPC 通知 */
  broadcast(notification: { method: string; params?: Record<string, unknown> }): void;
  close(): Promise<void>;
}

export function startFakeMcpHttpServer(
  options: FakeMcpHttpOptions,
): Promise<FakeMcpHttpServer>;
```

- **启动**：`http.createServer` → `server.listen(0, '127.0.0.1')` → 读 `address().port`（沿用 `remoteMcpServer.ts:317`）。
- **端口分配**：永远 `0`（系统分配），并行 worker 安全；断言只允许 `127.0.0.1`。
- **关闭**：遍历活动 SSE 流 `end()` → `server.closeAllConnections?.()` → `server.close()`（沿用 `remoteMcpServer.ts:335-340` 思路）；`close()` 幂等。
- **超时**：夹具本身不设；用例按需 `< 5000ms`，最慢 `20_000ms` 第三参数。
- **清理**：`afterEach` 必须 `await server.close()`，即使断言抛错也走 `finally`。

### 3.2 F2：假 MCP stdio 服务器（可编程运行器 + 子进程脚本）

- **文件路径**
  - 运行器：`src/main/utils/aiRuntime/testing/fakeMcpStdioServer.ts`
  - 子进程脚本：`src/main/utils/aiRuntime/testing/fixtures/fakeMcpStdioServer.mjs`
  - 自测：`src/main/utils/aiRuntime/testing/__tests__/fakeMcpStdioServer.test.ts`
- **职责**：用 `process.execPath` 拉起子进程，按 MCP 帧（换行分隔 JSON-RPC）驱动 `initialize`/`notifications/initialized`/`tools/list`/`tools/call`，记录 `stdout` 顺序与 `stderr`，支持退出/延迟/错误码注入。
- **脚本模式**：脚本通过 `argv[2]` 或环境变量 `FAKE_MCP_MODE` 选择 `modern|legacy|strict|cancel|custom-tools`；通过 `FAKE_MCP_FAIL` 注入 `json-rpc-error|exit-code|stderr|slow`。
- **接口签名（禁止 any）**

```ts
/** 子进程脚本模式 */
export type FakeMcpStdioMode =
  | 'modern'
  | 'legacy'
  | 'strict'
  | 'cancellable'
  | 'custom-tools';

/** 子进程失败注入 */
export type FakeMcpStdioFailure =
  | { kind: 'json-rpc-error'; method: string; code: number; message: string }
  | { kind: 'exit'; code: number; afterMs?: number }
  | { kind: 'stderr'; text: string }
  | { kind: 'hang'; method: string; ms: number };

export interface FakeMcpStdioOptions {
  mode: FakeMcpStdioMode;
  /** 自定义工具清单（mode=custom-tools 时生效） */
  tools?: readonly { name: string; description: string; inputSchema: Record<string, unknown> }[];
  failures?: readonly FakeMcpStdioFailure[];
}

export interface FakeMcpStdioMessage {
  readonly id?: string | number | null;
  readonly method?: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly result?: unknown;
  readonly error?: { code: number; message: string };
}

export interface FakeMcpStdioServer {
  /** 已发往子进程的请求（有序） */
  readonly requests: readonly { method: string; params: Record<string, unknown> }[];
  /** 子进程回给我们的响应/通知（有序） */
  readonly received: readonly FakeMcpStdioMessage[];
  readonly stderr: readonly string[];
  readonly pid: number;
  /** 发送请求并等待同 id 响应 */
  request(method: string, params?: Record<string, unknown>): Promise<FakeMcpStdioMessage>;
  /** 发送通知（无 id） */
  notify(method: string, params?: Record<string, unknown>): void;
  /** 等待某方法的通知 */
  waitForNotification(method: string, timeoutMs?: number): Promise<FakeMcpStdioMessage>;
  /** 强制结束（SIGKILL/Windows taskkill），幂等 */
  kill(): Promise<void>;
}

export function startFakeMcpStdioServer(
  options: FakeMcpStdioOptions,
): Promise<FakeMcpStdioServer>;
```

- **启动**：`spawn(process.execPath, [scriptPath, mode], { stdio: ['pipe','pipe','pipe'] })`；`node:readline` 解析 `stdout` 每行 JSON（沿用 `fakeDapAdapter.ts` 的 `process.execPath` 范式，但 DAP 用 Content-Length 帧、MCP 用换行帧）。
- **端口分配**：不涉及端口（纯 stdio）。
- **关闭**：先 `stdin.end()` 优雅退出，`kill` 超时后 `SIGKILL`；Windows 用 `child.kill()` 即可，必要时 `taskkill /PID /T /F`。
- **超时**：单请求默认 `2000ms`，`waitForNotification` 默认 `2000ms`；用例整体 `10_000~20_000ms`。
- **清理**：`afterEach(async () => { await server.kill(); })`；句柄在 `try/finally` 内。

### 3.3 F3：Provider OAuth 回调测试台

- **文件路径**
  - 测试台：`src/main/utils/aiRuntime/testing/oauthCallbackHarness.ts`
  - 自测：`src/main/utils/aiRuntime/testing/__tests__/oauthCallbackHarness.test.ts`
- **职责**：以 `node:http` 在 `127.0.0.1` 随机端口起回调服务器（或包装待测生产实现），驱动「合法 code / 错误 state / `error=access_denied` / 超时 / 端口占用回退 / 手动粘贴」六类回调；只做本地回环，不访问任何外网。
- **与 MCP 回调的关系**：行为基准完全对齐 `mcp/oauth/callback.ts:57/86/103/128`；Provider 级实现缺失时，测试台可先以「参考实现」跑红灯，生产实现补齐后切换为包装生产 `start()`。
- **接口签名（禁止 any）**

```ts
/** 回调 query（全部可选，由用例按场景拼） */
export interface OAuthCallbackQuery {
  code?: string;
  state?: string;
  error?: string;
  error_description?: string;
}

/** 回调结果 */
export type OAuthCallbackOutcome =
  | { kind: 'code'; code: string; state: string }
  | { kind: 'canceled'; error: string }
  | { kind: 'timeout' }
  | { kind: 'invalid-state'; receivedState: string | null };

/** 一次回调的 HTTP 观察值 */
export interface OAuthCallbackHttpResult {
  readonly status: number;
  readonly body: string;
  readonly contentType: string | null;
}

export interface OAuthCallbackHarnessOptions {
  /** 回调路径，缺省 /callback */
  path?: string;
  /** preferred port，缺省 0（随机） */
  port?: number;
  /** 期望 state；null 表示不校验 */
  expectedState?: string | null;
  /** 等待超时（毫秒），缺省 5000，便于测试；生产默认 300_000 见 callback.ts:103 */
  timeoutMs?: number;
  /** 是否允许 preferred port 被占时回退随机端口，缺省 true */
  allowPortFallback?: boolean;
}

export interface OAuthCallbackHarness {
  /** http://127.0.0.1:<实际端口><path> */
  readonly redirectUri: string;
  readonly port: number;
  readonly boundHost: '127.0.0.1';
  /** 收到过的回调 query（含无效的） */
  readonly requests: readonly OAuthCallbackQuery[];
  /** 启动后等待最终结果；超时按 timeoutMs */
  waitForOutcome(): Promise<OAuthCallbackOutcome>;
  /** 模拟浏览器回调，返回 HTTP 观察值 */
  sendCallback(query: OAuthCallbackQuery): Promise<OAuthCallbackHttpResult>;
  close(): Promise<void>;
}

export function startOAuthCallbackHarness(
  options?: OAuthCallbackHarnessOptions,
): Promise<OAuthCallbackHarness>;

/** 占用指定端口，制造回退场景 */
export function occupyPort(port: number): Promise<{ port: number; release(): Promise<void> }>;

/** 找当前空闲端口（不占用，仅探测） */
export function findFreePort(): Promise<number>;
```

- **端口分配**：优先 `port`（缺省 0）；`preferred` 被占且 `allowPortFallback` 时改用 0 并在结果中记录实际端口；`allowPortFallback=false` 时抛配置错误（对齐上游 port-fallback 语义）。
- **绑定**：只允许 `'127.0.0.1'`（对齐 `callback.ts:86`）；**禁止 `localhost`**，避免 DoH/IPv6 解析挂起（项目 Never 规则）。
- **启动/关闭**：`http.createServer().listen(port,'127.0.0.1')`；`close()` 先 `server.closeAllConnections?.()` 再 `server.close()`，幂等。
- **超时**：用例可传 `timeoutMs=50~200` 验证 O5「timeout → failed{code:'timeout'}，非 canceled」。
- **清理**：`afterEach` `close()` + `occupyPort` 的 `release()` 必须在 `finally` 释放，防止端口泄漏。

### 3.4 F4：临时 SQLite 夹具（真实文件优先，内存仅纯 SQL）

- **文件路径**
  - 夹具：`src/main/utils/sqlite3/testing/tempSqlite.ts`
  - 自测：`src/main/utils/sqlite3/testing/__tests__/tempSqlite.test.ts`
- **职责**：以 `fs.mkdtemp` + 真实 `better-sqlite3` 文件验证 schema 迁移、WAL、文件身份、`SQLITE_BUSY` 家族；`:memory:` 仅用于纯 DDL/DML 快速用例，**禁止**用内存库替代 WAL/BUSY/文件身份场景。
- **复用既有常量**：`sqliteConnectionPragmas.ts:18` `SQLITE_BUSY_TIMEOUT_MS`、`:21` `SQLITE_CONNECTION_PRAGMAS`、`:33` `applySqliteConnectionPragmas`；生产打开方式见 `knex.ts:189/191`。
- **接口签名（禁止 any）**

```ts
import type { Database as BetterSqliteDatabase } from 'better-sqlite3';

/** 单次迁移步骤 */
export type SqliteMigrationStep = {
  readonly name: string;
  readonly apply: (db: BetterSqliteDatabase) => void;
};

/** 临时 SQLite 句柄 */
export interface TempSqlite {
  readonly db: BetterSqliteDatabase;
  readonly path: string;
  /** 打开时的文件身份（dev:ino:birthtimeMs），用于跨重开比对 */
  identity(): { dev: number; ino: number; birthtimeMs: number };
  /** 用第二个连接持写锁（BEGIN IMMEDIATE），制造 BUSY */
  holdWriteLock(): BetterSqliteDatabase;
  close(): void;
  /** close + rm（Windows 重试） */
  cleanup(): void;
}

export interface TempSqliteOptions {
  /** mkdtemp 前缀，缺省 @yuna-sqlite- */
  prefix?: string;
  /** 是否应用生产 PRAGMA，缺省 true */
  pragmas?: boolean;
}

/** 真实文件临时库 */
export function createTempSqlite(options?: TempSqliteOptions): TempSqlite;

/** 内存库，仅纯 SQL；文档必须标注不适用于 WAL/BUSY/文件身份 */
export function createMemorySqlite(): { db: BetterSqliteDatabase; close(): void };

/** 依次执行迁移并记录；重复调用可验证幂等 */
export function applyMigrations(
  db: BetterSqliteDatabase,
  steps: readonly SqliteMigrationStep[],
): readonly string[];

/** 结构快照：SELECT name, sql FROM sqlite_master 的稳定排序结果 */
export function readSchemaSnapshot(db: BetterSqliteDatabase): readonly { name: string; sql: string }[];

/** better-sqlite3 错误归类：只有字符串 code，extendedCode 由映射表补齐 */
export interface SqliteErrorInfo {
  code: string;
  family: 'BUSY' | 'LOCKED' | 'OTHER';
  /** SQLite 扩展码：5/6/261/517/773，未知为 null */
  extendedCode: number | null;
}

export function classifySqliteError(error: unknown): SqliteErrorInfo;
```

- **错误映射表**（补足 better-sqlite3 无 `errno`）：

| `code` 字符串 | 扩展码 | 含义 |
|---|---|---|
| `SQLITE_BUSY` | 5 | 库被占用 |
| `SQLITE_LOCKED` | 6 | 表/共享缓存被锁 |
| `SQLITE_BUSY_RECOVERY` | 261 | 恢复中占用 |
| `SQLITE_BUSY_SNAPSHOT` | 517 | WAL 快照占用 |
| `SQLITE_BUSY_TIMEOUT` | 773 | busy_timeout 到期 |

- **端口分配**：无（文件系统）。
- **启动/关闭**：`createTempSqlite` 内 `mkdtempSync` + `new Database(dbPath)`；`close()` 关闭主连接（HIP 写锁连接由用例自己关）；`cleanup()` 用 `rmSync({recursive,force,maxRetries:5,retryDelay:100})`。
- **清理**：`afterEach(() => fixture.cleanup())`；Windows 下先关所有连接再删（沿用 `fakeSftpClient.test.ts:14-16`）。
- **隔离**：每个用例独立 `mkdtemp`，不共享 `DATABASE_PATH`；禁止触碰真实 `database.sqlite`。

### 3.5 F5：确定性 tokenizer mock

- **文件路径**
  - 夹具：`src/main/utils/aiRuntime/testing/tokenizerMock.ts`
  - 自测：`src/main/utils/aiRuntime/testing/__tests__/tokenizerMock.test.ts`
- **职责**：给压缩分窗/预算/折叠用例注入**确定性** `countTokens`，替代 `estimateTextTokens` 近似值；记录调用，便于断言预算边界。
- **现状锚点**：注入签名已存在——`contextReportCore.ts` 多处以 `countTokens: (text: string) => number` 注入；`localApproximationCore.ts:40` 为 `(text: string, provider?: string) => number`；既有测试直接用 `text.length`（`snapcompactReaderViewCore.test.ts:57`）。生产近似实现见 `tokenCounterCore.ts:79` `countTextTokensApprox`、`src/shared/ai/tokenCore.ts:86` `estimateTextTokens`。
- **接口签名（禁止 any）**

```ts
/** 计数策略 */
export type TokenizerMockStrategy =
  | { kind: 'chars'; perToken?: number }      // ceil(chars / perToken)
  | { kind: 'words' }                          // 空白分词数
  | { kind: 'fixed'; perText: number }         // 每段固定数值
  | { kind: 'table'; table: Readonly<Record<string, number>>; fallback: number };

/** 与生产注入点兼容的计数函数 */
export type CountTokensFn = (text: string, provider?: string) => number;

export interface TokenizerMock {
  /** 可直接注入 compaction/预算/折叠参数 */
  readonly countTokens: CountTokensFn;
  /** 每次调用的入参快照，有序 */
  readonly calls: readonly { text: string; provider?: string; result: number }[];
  /** 累计 token */
  total(): number;
  reset(): void;
}

export function createTokenizerMock(strategy: TokenizerMockStrategy): TokenizerMock;

/** 便捷：1 token/字符（下游既有测试同款） */
export function createCharTokenizer(): TokenizerMock;
```

- **确定性保证**：纯函数、无时钟、无随机；同一文本重复调用结果一致。
- **启动/关闭**：无资源，无需关闭；`reset()` 清空调用记录。
- **使用约束**：折叠/预算用例**必须**传 `countTokens`，不得依赖 `estimateTextTokens` 近似；断言时以 `calls` 长度/`total()` 表达预算消耗。

### 3.6 夹具清单汇总

| 编号 | 文件 | 类型 | 自测 |
|---|---|---|---|
| F1 | `src/main/utils/aiRuntime/testing/fakeMcpHttpServer.ts` | 真实 HTTP/SSE | `testing/__tests__/fakeMcpHttpServer.test.ts` |
| F2 | `src/main/utils/aiRuntime/testing/fakeMcpStdioServer.ts` + `testing/fixtures/fakeMcpStdioServer.mjs` | 子进程 stdio | `testing/__tests__/fakeMcpStdioServer.test.ts` |
| F3 | `src/main/utils/aiRuntime/testing/oauthCallbackHarness.ts` | 真实 HTTP 回环 | `testing/__tests__/oauthCallbackHarness.test.ts` |
| F4 | `src/main/utils/sqlite3/testing/tempSqlite.ts` | 真实文件 + better-sqlite3 | `sqlite3/testing/__tests__/tempSqlite.test.ts` |
| F5 | `src/main/utils/aiRuntime/testing/tokenizerMock.ts` | 纯函数 | `testing/__tests__/tokenizerMock.test.ts` |

> 迁移改动点：把 `mcp/host/__tests__/helpers/remoteMcpServer.ts` 主体上移为 F1，原文件保留 re-export。**该改动会动到既有测试设施**，按用户规则需 Sir 确认后再执行；本轮只记录方案。

---

## 4. Jest 配置需求

| 项 | 结论 | 依据/操作 |
|---|---|---|
| `testEnvironment` | **无需改**；默认自定义 jsdom，网络/子进程/SQLite 用例文件头加 `@jest-environment node` | `package.json:243`；`remoteHost.test.ts:2` 等 736 处既有用法 |
| `testTimeout` | **不设全局**；对慢用例逐条传第三参数（`}, 15_000)` / `}, 20_000)`） | 默认 5000ms；既有 `e12ExtensionAcceptance.test.ts:77` |
| `globalSetup` | **不引入** | 夹具全部按文件/用例自管理；全局钩子易与并行 worker 端口/进程冲突 |
| `globalTeardown` | **不引入** | 单项 `afterEach/afterAll` 足够；全局清理可能误杀并行用例子进程 |
| ESM/CJS | `.ts` 夹具走 ts-jest→CommonJS，**禁用 `import.meta`/顶层 await**；stdio 子进程脚本用 `.mjs`（`.erb` 的 `moduleFileExtensions` 不吃 `.mjs`，Jest 不收集） | `package.json:203-208`、`:262-269`；`tsconfig.test.json` `module: CommonJS` |
| 收集规则 | 夹具主体必须放 `testing/`（非 `__tests__`）；若放 `__tests__/helpers/` 才能被忽略 | `package.json:250-260`（`:254` `__tests__/helpers/`）；Jest 默认 `**/__tests__/**/*.[jt]s?(x)` 会把 `__tests__` 下任意 `.ts` 当测试 |
| 模块别名 | 夹具优先相对路径 import，避免 `@/_` 在 ts-jest 下解析差异 | 现有 `testing/*` 均为相对 import |
| 并发 | 端口全用 0；SQLite 全用独立临时目录；无共享固定端口/固定文件 | 夹具设计自身约束 |

**结论**：Jest 配置改动点 = **0 项强制**。仅当后续决定「把慢夹具用例集中到独立 project」时，才新增 `jest.integration.config.cjs`（可选，非本轮必须）。

---

## 5. 最小用例意图

> 只写测试意图与断言点，不写完整实现。

### 5.1 MCP stdio 握手与调用（F2）

- 意图：子进程夹具按 modern 模式完成 `initialize` → `notifications/initialized` → `tools/list` → `tools/call(echo)`。
- 断言点：`requests.map(r => r.method)` 严格等于 `['initialize','notifications/initialized','tools/list','tools/call']`；`tools/list` 返回至少 1 个 `echo`；`tools/call` 结果 `content[0].text === 'echo:<入参>'`；`stderr` 为空。

### 5.2 MCP HTTP 时代回退与错误注入（F1）

- 意图：legacy-http 模式先 `failNext({kind:'http-status', method:'server/discover', status:415})`，再正常 `initialize`/`tools/list`。
- 断言点：`seen` 中 `server/discover` 后紧跟 `initialize` 与 `notifications/initialized`；`stats.authFailures===0`；`tools/list` 成功；`close()` 后 `port` 可再次绑定（端口释放）。另一例：`malformedNext()` 后解析失败但连接可恢复。

### 5.3 OAuth 回调 state/取消/超时（F3）

- 意图：错误 state 被忽略、合法 code 才结算；`error=access_denied` 且 state 匹配 → `canceled`；超时 → `timeout`（非 canceled）；只绑 `127.0.0.1`。
- 断言点：先 `sendCallback({code:'attacker',state:'wrong'})` 后 `waitForOutcome()` 仍 pending（用 `Promise.race` 短超时验证未结算）；再 `sendCallback({code:'legit',state:expected})` → `{kind:'code', code:'legit'}`；`boundHost==='127.0.0.1'`；`timeoutMs=50` 场景 → `{kind:'timeout'}` 且 `requests` 不含有效 code。

### 5.4 临时 SQLite schema 幂等 + BUSY 家族（F4）

- 意图：真实文件上重复应用迁移不报错；第二连接 `BEGIN IMMEDIATE` 下写迁移触发 BUSY；提交后可写。
- 断言点：`readSchemaSnapshot` 两次调用完全一致；持锁连接存在时 `expect(classifySqliteError(err).family).toBe('BUSY')` 且 `extendedCode ∈ {5,261,517,773}`；释放后 `INSERT` 成功；`identity().ino` 与重开文件后一致（验证未误删/重建）。

### 5.5 tokenizer mock 驱动预算边界（F5）

- 意图：用 `table` 策略让每段文本固定占用已知 token，验证 summary window 预算在临界点恰好截断/保留。
- 断言点：`summaryTokens` 等于预期固定和；`countTokens.calls.length` 等于被计数的段数；临界值 `budget-1` 保留、`budget+1` 触发裁剪；全程不调用真实 `estimateTextTokens`（可用 `jest.spyOn` 断言未调用）。

### 5.6 node 与 jsdom 边界（规范用例）

- 意图：同一夹具在 `@jest-environment node` 下可 `import http/fs/better-sqlite3`；在默认 jsdom 下 elicitation 表单测试可 `render`。
- 断言点：node 文件能成功 `server.listen(0,'127.0.0.1')` 且 `typeof globalThis.document === 'undefined'`；jsdom 文件 `typeof document === 'object'` 且表单提交走 `onFinish`。

---

## 6. 安全与隔离

1. **禁止真实外网**：所有服务器 `listen(0, '127.0.0.1')`；`fetch` 只打 `127.0.0.1`；若需模拟远端，复用 `createScriptedFetch`，不发真实请求。
2. **禁止真实凭证**：token 用 `test-token` / `fixture-secret` / `sk-test` 等假值；OAuth `code` 用 `legit-code`；禁止读取用户 `~/.omp` 或系统凭据。
3. **禁止 `localhost` 域名**：统一 `127.0.0.1`（对齐项目 `check-localhost-banned` 规则与 `callback.ts:86`）。
4. **文件隔离**：SQLite 只写 `os.tmpdir()` 下 `mkdtemp` 目录；不触碰 `DATABASE_PATH`；临时目录清理带 Windows 重试。
5. **进程隔离**：stdio 子进程必须在 `afterEach` kill；`kill()` 幂等；禁止遗留孤儿 node 进程。
6. **端口隔离**：固定端口仅用于「占用制造回退」用例，且 `release()` 必在 `finally`；其余一律 0。
7. **无凭据落盘**：夹具不写任何 token/secret 到仓库或日志；`stderr` 断言只做包含/为空。
8. **并行安全**：夹具不写全局单例；不修改 `process.env` 后不恢复（如确需 env，用例 `afterEach` 还原）。

---

## 7. 风险与待决

| # | 问题 | 影响 | 待决 / 建议 |
|---|---|---|---|
| 1 | F1 需迁移现有 `remoteMcpServer.ts` 主体 | 会改到既有测试设施（`host/__tests__/helpers`） | **需 Sir 确认**是否允许迁移；否则保留双份，接受少量重复 |
| 2 | Provider 级 OAuth 回调服务器尚未实现 | F3 无法直接包装生产实现 | 先由 F3 参考实现跑红灯；生产模块（建议 `aiHelper/ai/provider/omp/callbackServer.ts`）落地后切换包装 |
| 3 | better-sqlite3 无 `errno` | R4-03 的「同时断言 errno」无法照搬 | 用 `classifySqliteError` 映射表补 `extendedCode`；只断言 `code` 字符串 + 映射码 |
| 4 | `SQLITE_BUSY_SNAPSHOT`(517)/`TIMEOUT`(773) 触发条件依赖 WAL/并发时序 | 用例可能不稳定/偶发通过 | 用 `holdWriteLock` 稳定触发 BUSY；SNAPSHOT 用例标记 `test.flaky` 风险并在 CI 多次跑 |
| 5 | stdio 子进程在 Windows 的 kill/端口清理 | 偶发孤儿进程 | `kill` 后 `waitForExit` 超时才 `SIGKILL`；CI 用 `--runInBand` 跑 F2 自测（可选） |
| 6 | jsdom 默认环境注入 `jest-polyfills` 的 `setImmediate` | 与 fake timers 细节未知 | 需在 F5/超时用例落红后实测（未验证，列入待决） |
| 7 | `testTimeout` 是否全局提升到 15000 | 影响全仓慢用例判定 | 建议保持默认 + 逐用例显式超时；不全局改 |
| 8 | 是否需要 `globalTeardown` 清理孤儿进程 | 并行安全 | 建议不引入；改由每文件 `afterAll` 兜底 |

---

## 8. 结论

1. R4-03 的设施缺口在本轮被**收敛为 5 个夹具模块**：MCP HTTP/SSE（F1）、MCP stdio（F2）、OAuth 回调测试台（F3）、临时 SQLite（F4）、tokenizer mock（F5）；其中 F1/F2 以「提升既有设施 + 补可编程驱动」为主，F3/F4/F5 为净新增。
2. 所有夹具遵循同一组硬约束：`127.0.0.1` + 端口 0、无真实外网/凭证、`afterEach` 清理、`close()/kill()` 幂等、无 `any`。
3. Jest 侧**无需强制配置改动**：node 环境用文件头 docblock、超时用逐用例第三参数、helper 放 `testing/` 或 `__tests__/helpers/`；不引入 `globalSetup/teardown`。
4. 唯一需要 Sir 决策的是**是否迁移现有 `remoteMcpServer.ts`**（第 7 节 #1）；其余为实施细节，可在目标分支先跑基线后逐条落红。
5. 本文件为只读产出，未改任何业务代码、未运行测试；所有结论均可回溯到第 2 节的 `文件:行号` 证据。
