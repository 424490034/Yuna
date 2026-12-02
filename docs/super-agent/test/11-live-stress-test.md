# Super-agent 实机压力测试（可立即执行版）

> **本文件与 [08-test-stress-recovery.md](08-test-stress-recovery.md) 的区别**
> 08 是清单式用例（TC-S-01~22），其中多数依赖真实 IM 群、cron、GitHub、worktree 准备、多 stateDir，
> **在当前实现上无法执行**（见 §1）。本文只收「今天就能跑、跑完有确定断言」的压力用例，
> 并在 §1 明确登记哪些压力维度**当前不可测**，避免出现「写了用例但永远跑不了」。

---

## 0. 文档定位

| 项 | 内容 |
|---|---|
| 测试层级 | L4（压力与恢复）+ 穿透性专项 |
| 前置文档 | [00-test-plan.md](00-test-plan.md)（四条铁律）、[01-test-infra.md](01-test-infra.md)（基建） |
| 被测代码 | `src/main/utils/aiRuntime/superagent/`（下文简写为 `sa/`） |
| 环境 | dev 实例，`pnpm start:debug*`，真实模型，真实 token 消耗 |
| 证据根目录 | `node_modules/.cache/sa-stress/` |
| 报告目录 | `docs/super-agent/test/reports/` |

**四条铁律沿用 00 篇**：R1 真实模型、R2 真实链路、R3 可复现、R4 证据留存。

---

## 1. 能力边界（先读这一节，它决定测什么）

> 每一条都经代码核实，附证据位置。**标 ❌ 的项目不要写用例**，写了也跑不出结果。

### 1.1 入口能力

| 入口 | 状态 | 证据 |
|---|---|---|
| 面板人工 `POST /ai/superagent/triggers/human` | ✅ 可用，且已走摄入扇出 | `sa/httpWrite.ts:229` `createHumanTrigger` |
| IM 渠道消息 → Trigger | ❌ 实机常驻时降级 `skipped` | `sa/channelTriggerBridge.ts:42` → `sa/runtimeCore.ts:98`；`runtimeCore` 用 `openSuperAgentStore(stateDir)` 二次申请同一 `state.lock`，与主运行时冲突，`ensureStore` 捕获后返回 null |
| cron / 定时 | ❌ 未实现 | `IdeSchedulerService` 无任何 superagent 引用 |
| GitHub / CI Webhook | ❌ 未实现 | `source:'github'` 仅出现在 gate 判定与 id 派生 |

**结论**：压力测试的**唯一真实入口**是面板人工入口。所有「消息洪峰」类用例都从它发压。

**请求正文的真实上限（必读，决定 PS-11 怎么写）**：

| 环节 | 行为 | 证据 |
|---|---|---|
| 落库预览 | `preview: text.slice(0, 500)` | `sa/httpWrite.ts:271` |
| 工单输入 | 只记 `{id, kind:'trigger', triggerId, at}`，**不含正文** | `sa/ticketEngine.ts:107-119` |
| worker 首轮提示 | 只含 `工单 id / 标题 / 授权范围 / 待处理输入 id` | `sa/workerProvider.ts:55-68` |
| worker 取正文的唯一途径 | `orchestrator_read(resource:'trigger', id)` → 返回 `preview` | `sa/tools/executorTools.ts:157-173` |

**因此：worker 能看到的用户原话上限是 500 字符。** 超过部分不会进入模型上下文。
这不是缺陷登记，是当前实现的确定行为——压测必须按它断言，否则写出跑不通的期望。


### 1.2 并发与资源上限

| 项 | 实际值 | 证据 |
|---|---|---|
| `maxWorkers` | **恒 3**，无任何写入端点 | `sa/runtime.ts:117` `DEFAULT_MAX_WORKERS`；读 KV `executor.maxWorkers`，但 `SETTINGS_GROUPS` 不含该键，`PUT settings/:block` 写不进去 |
| 槽位语义 | `launches() = max - running - wakes` | `sa/executorSlots.ts:47` |
| 「人的额外槽」 | 仅测试调用，生产未触发 | `reserve(ticketId,'person')` 仅出现在单测 |
| effects 批量 | `batchSize=16`、`tickMs=2000` | `sa/effectsCore.ts:109,111` |
| effects 并发 | launch=`slots.launches()`、delivery=4、assessment=1、reply=1 | `sa/executorCore.ts:344,354`、`sa/runtime.ts:458,292` |
| `relay` / `notice` | 无 handler（骨架） | `sa/runtime.ts` 仅注册 reply / assessment |
| SQLite | 单连接 + WAL + `busy_timeout=5000` + `synchronous=NORMAL` | `sa/storeSchema.ts:7-11` |
| 入站限流 | **无** | 全目录无 rate limiter |
| Trigger 深度上限 | **无** | 同上 |
| 每 Thread 并发评估 | 1（同 Thread 后续 Trigger 等结算） | `sa/evalDriver.ts:146` |
| 评估超时 | 10 分钟 | `sa/runtime.ts:120` |
| worker 单轮超时 | 30 分钟（事件桥） | `sa/workerTurnBridge.ts` |

### 1.3 工作区能力（关键限制）

| 项 | 实际行为 | 证据 |
|---|---|---|
| worker 工作根 | `readIdeWorkspaceRoot()` → 已注册窗口根 → 状态目录；**首次解析后写入 `workerRoot.value` 永久缓存** | `sa/runtime.ts:156-187`，L157 `if (workerRoot.value) return` |
| 切换 IDE 工作区 | ❌ **worker 不跟随**（缓存不失效） | 同上 |
| 组合工作区（多 folder） | ❌ 只取单根 | `readIdeWorkspaceRoot` 返回单个 `root` |
| `execution.prepareCommand` | ❌ **从不执行**，仅用于决定「用工单目录还是工作根」 | 全目录无 `child_process`；`sa/executorCore.ts:158` 只读字符串判断 |
| worktree 隔离 | ❌ 无 | 同上 |
| 同实例多工作区并发 | ❌ 所有工单共用同一工作根 | `sa/runtime.ts:364` |

**因此「多工作区」只有一条真实可行路径**：**多实例并行**（见 §4 末尾的「多实例搭法」与 [12 篇](12-live-realistic-scenarios.md)）。每个实例用独立 `YUNA_DEBUG_USER_DATA`（= 独立 stateDir + 独立目录锁），独立 Vite 端口，独立 CDP 端口，各自 `workspace:openPath` 打开不同工作区。

### 1.4 多实例可行的依据

| 机制 | 证据 |
|---|---|
| nodeServer 端口自动递增 | `nodeServer/index.ts:88-100`：`checkPort` 失败则 `startServer(port+1)` 递归 |
| stateDir 随 userData 变 | `sa/stateDir.ts:15-22` 取 `app.getPath('userData')` + `/super-agent`；`bootstrapUserData.ts:15-27` 优先级 `YUNA_DEBUG_USER_DATA` 最高 |
| 目录锁按 stateDir 隔离 | `sa/storeLock.ts`，锁文件在各自 stateDir 下，互不冲突 |
| servePort 可回读 | 写入 `StoreStorageKey.LocalServePort` → 各实例 `config.json`；同时写 `ready(-ide).json` |

**三个必须处理的多实例约束**：

| 约束 | 证据 | 处理 |
|---|---|---|
| `ready` 文件路径基于 `process.cwd()` | `debugReady.ts:11` | 必须从**不同 worktree** 启动 |
| **Vite dev server 端口固定 3000** | `vite.config.ts:915-921`；且渲染层页面 URL 写死 `process.env.PORT \|\| 3000`（`yunaAppWindow.ts:134-136`） | 第二实例必须显式 `$env:PORT='3001'` |
| `ready` 文件名按会话模式分 | `debugReady.ts:27`：`YUNA_DEBUG_STARTUP='ide'` → `ready-ide.json`，否则 `ready.json` | 采脚本时用 `SA_READY_FILE` 指定 |

### 1.5 旧文档中需要修正的五处

| 旧文档说法 | 实际 |
|---|---|
| `YUNA_SUPERAGENT_STATE` 用于隔离 stateDir（00 篇 §4.1） | **代码零引用**，不生效。正确做法是 `YUNA_DEBUG_USER_DATA` |
| DB 文件名 `superagent.sqlite`（01 篇 §5.1） | 实际为 **`orchestrator.sqlite`** |
| 就绪文件恒为 `ready.json`（01 篇 §1.2） | `ide` 专属模式写 **`ready-ide.json`**（`debugReady.ts:27`） |
| 用户正文完整送达 worker（07 篇 E2E 假设） | 只经 `preview` 截断 **500 字符**（`httpWrite.ts:271`）；全文不在工单输入里 |
| `workspace:openPath` 传 `yunaWinId='ide'`（本文旧版 §3.2） | 非空 winId 走**窗口级**分支，不写全局快照 → worker 拿不到工作根。必须传**空串** |

---

## 2. 加压模型：压力从哪里来

系统有四个真实压力源，每个都有确定的瓶颈点：

| 压力源 | 施加方式 | 首个瓶颈 | 观察指标 |
|---|---|---|---|
| **P1 并发工单** | 同时投递 N 条独立任务 | `maxWorkers=3` | running/queued 计数、补位时延 |
| **P2 同 Thread 洪峰** | 同一 threadKey 短时间投 M 条 | 每 Thread 仅 1 个评估 + 同线程轮次串行 | trigger 合并数、ticket 数是否 = 1 |
| **P3 人工动作风暴** | stop/retry/requeue/pause 高频交错 | effects `reply=1` 有序、`delivery=4` | 动作生效时延、有无卡死态 |
| **P4 重启抖动** | 执行中 `kill -9` 后重启，重复 K 次 | `state.lock` stale 30s + 恢复扫描 | 工单零丢失、无重复外部动作 |

辅助压力源（用于穿透）：

| 压力源 | 施加方式 | 瓶颈 |
|---|---|---|
| P5 写竞争 | 高频投递 + 3 worker 同时写库 | SQLite 单连接 + busy_timeout 5s |
| P6 超大输入 | 超长 prompt / 大文件任务 | worker 适配器 `maxMessageLength=100_000` |
| P7 长跑 | 2 小时持续投递 | 内存/句柄/effect 队列残留 |

---

## 3. 通用准备

### 3.1 隔离环境并启动

```powershell
# 必须在独立 worktree（避免其他会话编辑触发 dev 主进程重建重启）
cd d:\code\me\yuan-platform\.worktrees\super-agent-harness

# 隔离 userData → 独立 stateDir + 独立目录锁
$env:YUNA_DEBUG_CDP_PORT='9223'
$env:YUNA_DEBUG_INSPECT_PORT='9230'
$env:YUNA_DEBUG_USER_DATA='node_modules/.cache/stress-userdata'
$env:YUNA_PREFIX_DUMP_DIR='node_modules/.cache/yuna-prefix-dumps'
$env:YUNA_DEBUG_STARTUP='ide'
$env:YUNA_DEBUG_FORCE_DEV='1'
node node_modules\vite\bin\vite.js
```

**就绪文件名取决于会话模式**（`src/main/utils/debugReady.ts`）：

| 模式 | 环境变量 | 就绪文件 | 默认 CDP |
|---|---|---|---|
| IDE 专属（本节，单实例压测用） | `YUNA_DEBUG_STARTUP='ide'` | `node_modules/.cache/yuna-debug/ready-ide.json` | 9223 |
| 主窗口（LR-08 关窗场景用） | 不设 `YUNA_DEBUG_STARTUP` | `node_modules/.cache/yuna-debug/ready.json` | 9222 |

```powershell
$readyFile = 'node_modules\.cache\yuna-debug\ready-ide.json'
$deadline = (Get-Date).AddSeconds(120)
while (-not (Test-Path $readyFile) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
$ready = Get-Content $readyFile -Raw | ConvertFrom-Json
"servePort=$($ready.servePort) pid=$($ready.pid)"
```

`ready` 里带 `pid`——**PS-09 的 kill -9 就杀这个 pid**，不要按进程名杀（会连带杀掉其他会话的 Electron）。

### 3.2 必须打开一个真实工作区

**不做这一步，所有工单会以 `PrepareFailed` 失败**：`executorCore.ts` 的 `resolveTicketDirectory` 在无 `prepareCommand` 时向 `readWorkerRoot()` 要工作根，拿不到就抛 `No workspace is open in the IDE...`。

```powershell
$base = "http://127.0.0.1:$($ready.servePort)"

$body = @{ action='workspace:openPath'; args=@('D:\code\me\yuan-platform\.worktrees\super-agent-harness'); yunaWinId='' } | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri "$base/api/ide/workspace/rpc" -Method Post -ContentType 'application/json' -Body $body
```

要点：

- **`yunaWinId` 必须传空串**。传任何非空值会走「窗口级工作区」分支（`workspaceMountRpc.ts:168`），只改该窗口的注册表，**不写全局快照**；而 `readIdeWorkspaceRoot()` 读的是全局快照 `root`（`workspaceSnapshotStore.ts:189`），于是 worker 仍拿不到工作根。
- 空串走 legacy 分支 → `updateRoot(target)` 写全局快照（`workspaceMountRpc.ts:180`）。

校验：

```powershell
$check = @{ action='workspace:get'; args=@(); yunaWinId='' } | ConvertTo-Json -Depth 5
(Invoke-RestMethod -Uri "$base/api/ide/workspace/rpc" -Method Post -ContentType 'application/json' -Body $check).root
# 必须回显 D:\code\me\yuan-platform\.worktrees\super-agent-harness
```

### 3.3 统一采集脚本

把下面保存为 `node_modules/.cache/sa-stress/collect.cjs`（**不提交仓库**）：

```javascript
// 压力测试采集器：HTTP 视图 + DB 原始行
// info 注意：本脚本是独立 node 进程，process.memoryUsage() 测的是采集器自己，
// info 不是 Electron 主进程。进程指标必须用 PowerShell 按 ready.json 的 pid 采（见 §3.5）。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const READY_FILE = path.resolve(
  process.env.SA_READY_FILE ?? 'node_modules/.cache/yuna-debug/ready-ide.json',
);
const ready = JSON.parse(fs.readFileSync(READY_FILE, 'utf8'));
const PORT = ready.servePort;
const PID = ready.pid;
// stateDir 由 YUNA_DEBUG_USER_DATA 决定：userData/super-agent/orchestrator.sqlite
const USER_DATA = path.resolve(
  process.env.SA_USER_DATA ?? 'node_modules/.cache/stress-userdata',
);
const DB = path.join(USER_DATA, 'super-agent', 'orchestrator.sqlite');

const get = (url) =>
  new Promise((res, rej) => {
    http.get(`http://127.0.0.1:${PORT}/api${url}`, (r) => {
      let o = '';
      r.on('data', (c) => (o += c));
      r.on('end', () => res({ status: r.statusCode, body: o }));
    }).on('error', rej);
  });

const post = (url, body) =>
  new Promise((res, rej) => {
    const d = JSON.stringify(body ?? {});
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        path: `/api${url}`,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) },
      },
      (r) => {
        let o = '';
        r.on('data', (c) => (o += c));
        r.on('end', () => res({ status: r.statusCode, body: o }));
      },
    );
    req.on('error', rej);
    req.write(d);
    req.end();
  });

// info GET 路由同时放行 POST，故检索类用 post 更稳妥（避免个别代理吞掉 query）
const getJson = async (url) => JSON.parse((await get(url)).body);

// info 采样一次：工单阶段分布 + 队列深度 + 计数（DB 用只读连接，避免干扰主进程 WAL）
async function sample() {
  const tickets = (await getJson('/ai/superagent/tickets?stage=open&limit=200')).items ?? [];
  const state = await getJson('/ai/superagent/state');
  const db = new DatabaseSync(DB, { readOnly: true });
  const count = (sql) => db.prepare(sql).get().c;
  const out = {
    at: new Date().toISOString(),
    pid: PID,
    executor: state.executor,
    paused: state.paused,
    personCount: state.personCount,
    problemCount: state.problemCount,
    masterId: state.masterId,
    restarts: state.restarts,
    stage: tickets.reduce((m, t) => ((m[t.stage] = (m[t.stage] ?? 0) + 1), m), {}),
    counts: {
      trigger: count('SELECT COUNT(*) c FROM trigger_row'),
      eval: count('SELECT COUNT(*) c FROM eval_row'),
      decision: count('SELECT COUNT(*) c FROM decision'),
      ticket: count('SELECT COUNT(*) c FROM ticket'),
      openTicket: count('SELECT COUNT(*) c FROM ticket WHERE ended_json IS NULL'),
      effect: count('SELECT COUNT(*) c FROM effect'),
      delivery: count('SELECT COUNT(*) c FROM delivery_row'),
      receipt: count('SELECT COUNT(*) c FROM reply_receipt'),
    },
    effectByKind: db.prepare('SELECT kind, COUNT(*) c FROM effect GROUP BY kind').all(),
    // info 投递失败（工单上 delivery_json 非空）——PS-04/PS-06 的关键断言
    deliveryFailed: count('SELECT COUNT(*) c FROM ticket WHERE delivery_json IS NOT NULL'),
    // info 未投递输入（undelivered_json 非空数组）——消息丢失检测
    withUndelivered: count(
      "SELECT COUNT(*) c FROM ticket WHERE json_array_length(undelivered_json) > 0",
    ),
  };
  db.close();
  return out;
}

module.exports = { get, getJson, post, sample, PORT, PID, DB };
```

### 3.4 证据目录

```powershell
New-Item -ItemType Directory -Force node_modules\.cache\sa-stress | Out-Null
```

### 3.5 压力前基线（必须记录）

进程指标**必须按 pid 采**（`ready.json` 里的 pid 指向 Electron 主进程）：

```powershell
$pid0 = $ready.pid
$p = Get-Process -Id $pid0
"RSS_MB=$([math]::Round($p.WorkingSet64/1MB,1)) Handle=$($p.HandleCount) Thread=$($p.Threads.Count)"

# electron 是多进程：渲染进程也要看，但 super-agent 全在主进程，主进程指标即可
(Get-Process electron -ErrorAction SilentlyContinue | Measure-Object).Count
```

| 项 | 采集方式 |
|---|---|
| 起始计数 | `node -e "require('./node_modules/.cache/sa-stress/collect.cjs').sample().then(s=>console.log(JSON.stringify(s,null,2)))"` |
| 主进程 RSS / 句柄 / 线程 | 上面的 PowerShell（按 `$ready.pid`） |
| 锁文件时间戳 | `(Get-Item node_modules\.cache\stress-userdata\super-agent\state.lock).LastWriteTime` |
| WAL 大小 | `(Get-Item node_modules\.cache\stress-userdata\super-agent\orchestrator.sqlite-wal).Length` |

---

## 4. 压力用例

> 编号 `PS-<压力源>-<序号>`。每条含**瓶颈机制 → 施压 → 断言 → 失败判据**。
> 断言一律用「HTTP 视图 + DB 原始行」双口径，避免只看兜底文案。

### PS-01 并发闸门：12 条独立任务不得超发

| 项 | 内容 |
|---|---|
| 瓶颈 | `maxWorkers=3`，`slots.launches()` 严格扣减 |
| 目的 | 验证「绝不超发」与「不丢单」 |
| 前置 | 清空 stateDir；`executor.pause=false` |

**两条必须先知道的实现约束**（否则脚本必然跑错）：

| 约束 | 原因 | 规避 |
|---|---|---|
| 每条必须带**不同 `threadId`** | 不传则一律 `ide:thread:harness-console`（`httpWrite.ts:239-242`），同 Thread 的候选会**合批成 1 张单**（`evalDriver.ts:132-140`） | body 里逐条传 `threadId: 'ps01-<i>'` |
| 投递**不能挤在同一毫秒** | `objectId = human-${Date.now()}`（`httpWrite.ts:244`），同毫秒 + 同 at → Trigger id 相同 → 幂等判重返回 400 `notAdmissible` | 逐条发送，间隔 ≥5ms |

> 这两条本身也是被测行为：见 PS-03（合批）与 PS-14（同毫秒碰撞）。

| 项 | 内容 |
|---|---|
| 步骤 | ① 逐条（间隔 5ms）投 12 条，各自不同 `threadId`<br>② 每 3 秒 `sample()` 一次，共 40 次<br>③ 等全部结束 |
| 施压脚本 | 见下方 `burst.cjs` |

**预期耗时**：每张单都要先过一轮评估（`assessment` effect 并发上限 1，`runtime.ts:458`），
即 12 次串行模型轮。按单轮 20~60 秒估算，**建单完成需 4~12 分钟**——这是设计使然，不是失败。

| 断言 | 内容 |
|---|---|
| ① | 任意采样点 `executor.running ≤ 3` |
| ② | `trigger_row` 最终 = 12，且**无 `pending`/`evaluating` 残留** |
| ③ | `ticket` 最终 = 12（每 thread 一张） |
| ④ | `decision` 中 `kind='accept'` 的行数 = 12 |
| ⑤ | 收尾后 `effect` 明细为空、`withUndelivered=0`、`deliveryFailed=0` |

| 失败判据 | 含义 |
|---|---|
| 出现 `running ≥ 4` | 槽位扣减失效（P0） |
| `ticket < 12` | 合批或幂等误伤（检查是否漏传 threadId） |
| 有工单卡 `working/queued` 超 15 分钟 | launch effect 未被调度 |

**证据**：`sa-stress/PS-01-samples.jsonl`、末次 `sample()`、`SELECT id,title,ended_json FROM ticket`、
`SELECT kind,COUNT(*) FROM decision GROUP BY kind`。

```javascript
// node_modules/.cache/sa-stress/burst.cjs —— 投递 N 条独立任务（不同 threadId + 5ms 间隔）
const { post } = require('./collect.cjs');
const N = Number(process.argv[2] ?? 12);
const tag = process.argv[3] ?? 'ps';

/** 造一条可独立建单的任务：不同 threadId 才能各成一张单 */
const fireOne = (i) =>
  post('/ai/superagent/triggers/human', {
    threadId: `${tag}-${i}`,
    text: `[${tag}-${i}] 统计 docs/super-agent/design 目录下 .md 文件数量，只回答数字`,
  });

(async () => {
  const t0 = Date.now();
  const results = [];
  for (let i = 0; i < N; i += 1) {
    // info 间隔 5ms：避开 objectId 的毫秒级碰撞，同时保持足够短的到达间隔
    results.push(await fireOne(i));
    await new Promise((r) => setTimeout(r, 5));
  }
  const ok = results.filter((r) => r.status === 200).length;
  console.log(JSON.stringify({ elapsedMs: Date.now() - t0, ok, total: N, results }));
})();
```

> 若 `ok < N`，先看失败项的响应体：`code=notAdmissible` 且 message 含 `Duplicate` → 间隔不足；
> 其它 4xx → 记录并按 FAIL 处理。

### PS-02 补位：完成一个立即补一个

| 项 | 内容 |
|---|---|
| 瓶颈 | 槽位释放 → `launch` effect 重排（`executorSlots.ts:47`） |
| 步骤 | 复用 PS-01 的 12 条，采样时同时记录 `executor.running` 与 `stage.working` |
| 断言 | ① 每当有工单离开 `working`，8 秒内 `running` 回到 3（allow ±1 拍，`tickMs=2000`）<br>② 全程不存在「`running < 3` 且 `queued > 0」持续超过 15 秒 |
| 失败判据 | 出现空转窗口 > 15 秒（launch 未被 kick） |
| 证据 | 采样序列中 `queued` 与 `running` 的时间对齐 |

### PS-03 同 Thread 洪峰：M 条消息必须合批为 1 张工单

| 项 | 内容 |
|---|---|
| 瓶颈 | 每 Thread 仅 1 个活跃评估（`evalDriver.ts:146`）；`pickable` 要求未被决策覆盖 |
| 目的 | 验证「消息洪峰不炸成 M 张单」 |
| 步骤 | ① **同一 `threadId`**（如 `ps03-flood`）在 5 秒内投 M=10 条，间隔 ≥5ms<br>② 观察至评估结算完成 |
| 断言 | ① `SELECT COUNT(*) FROM ticket` **为 1**<br>② 该 ticket 的 `json_array_length(inputs_json)` **≥ 8**（允许个别被合批窗口切分到下一轮）<br>③ 该 thread 的 `decision` 中 `kind='accept'` 只有 1 条<br>④ 无 `trigger_row.disposition` 残留 `evaluating` |
| 失败判据 | 出现第二张工单；或 `disposition` 卡 `evaluating` 超过 15 分钟 |
| 证据 | `SELECT id,json_array_length(inputs_json) FROM ticket`、`SELECT * FROM decision` |

> **为何断言是「≥8」而不是「=10」**：`pass()` 每 2 秒跑一次，若第 1 条已建出评估并在结算，
> 后续几条会进入下一轮合批窗口。设计允许分批，**不允许炸成多张单**。
> M 越大（试 30）越能暴露分批边界问题。

### PS-04 同线程轮次串行：不得出现双轮并发

| 项 | 内容 |
|---|---|
| 瓶颈 | `workerTurnBridge.ts:54` 的 `running.get(threadId)` 串行化：后到轮次必须 `await previous.done` |
| 步骤 | ① 投 1 条长任务（如「逐份读取 design 目录 50 个文件并统计行数」）<br>② 在其 `stage=working` 期间，再投 5 条**同 threadId** 消息<br>③ 全程不干预 |
| 断言 | ① `sample().deliveryFailed === 0`（`ticket.delivery_json` 全为 null）<br>② `sample().withUndelivered === 0`<br>③ `effect` 表中不再残留 `kind='delivery'` 行<br>④ 最终 report 文本覆盖后续 5 条的内容 |
| 失败判据 | 出现 `ticket.delivery` 非空（投递失败）；或 `undelivered` 长期不收敛；或 delivery effect 反复重试 |
| 证据 | `SELECT id,delivery_json,undelivered_json FROM ticket`、`SELECT * FROM effect WHERE kind='delivery'` |

> **为何聚焦这三项**：`delivery` effect 是 quiet 的（`executorCore.ts:354`），失败不会报健康 error，
> 只会写到 `ticket.delivery`（`assignmentsPart.ts:138-145`）。所以**必须查 DB 字段，不能看健康面板**。

### PS-05 人工动作风暴：stop / retry / requeue / pause 高频交错

| 项 | 内容 |
|---|---|
| 瓶颈 | `reply` 有序且并发 1（`runtime.ts:292`）；`delivery` 并发 4 quiet；retry 仅在 `canRetry` 为真时可用 |
| 步骤 | ① 用 PS-01 造出 3 张 `working` 工单<br>② 每 500ms 交替：`pause(true)` → `pause(false)` → `stop` 一张 → `retry` 该张 → `requeue` 一条 trigger，重复 20 轮<br>③ 结束后观察 2 分钟 |
| 断言 | ① 全部响应为 **200** 或 **400 + 契约码**（`notRetryable` / `ticketEnded` / `workerDecides` 属正常拒绝）<br>② **无 5xx**<br>③ 恢复 `pause(false)` 后 `effect` 收敛为空<br>④ 无工单永久停在 `person/delivery` |
| 失败判据 | 出现 5xx；或 effect 20 分钟不收敛；或工单进入不可逆死态 |
| 证据 | 全量动作响应日志（含 status 与 body.code）+ 末次 `sample()` |

> **`retry` 的真实语义**（`ticketCore.ts:213`）：仅 `!ended && (等人 || 有 delivery)` 可重试。
> 对 `working` 中的工单 retry 会得到 400 `notRetryable`——这是**正确行为**，不算失败，
> 但要在报告里明确区分「拒绝」与「错误」。

### PS-06 运行中跟进：turn 未结束时到达的新消息

| 项 | 内容 |
|---|---|
| 瓶颈 | 同线程串行（PS-04）+ 扇出把新消息追加到**同一张**工单 |
| 步骤 | ① 投长任务 A（threadId=`ps06`）<br>② 等 20 秒确认 `stage=working`<br>③ 用**同一 threadId** 投 B、C 两条追问<br>④ 全程不干预 |
| 断言 | ① `ticket` 计数不变（仍 1 张）<br>② `inputs_json` 长度 = 3（A + B + C）<br>③ `assignments_json` 中派工 id 数量不变（`1`）<br>④ 收尾时 `withUndelivered = 0`<br>⑤ worker 最终 report 覆盖三个问题 |
| 失败判据 | 新建了第二张单；或 B/C 从未被处理（`undelivered` 残留） |
| 证据 | `SELECT id,json_array_length(inputs_json),json_array_length(assignments_json) FROM ticket` + `report.summary` 文本 |

### PS-07 Effect 积压与恢复

| 项 | 内容 |
|---|---|
| 瓶颈 | `batchSize=16`、`tickMs=2000`（`effectsCore.ts:109-111`）、`reply` 有序且并发 1 |
| 步骤 | ① 用 `burst.cjs 40` 投 40 条（各自不同 threadId）<br>② 每 5 秒 `sample()` 记录 `counts.effect` 与 `effectByKind`<br>③ 等到 `effect` 收敛为 0 或超 60 分钟 |
| 断言 | ① `effect` 行数整体单调下降（允许单拍抖动）<br>② 最终 `counts.effect = 0`<br>③ `trigger_row` 无 `pending` / `evaluating` 残留<br>④ `effectByKind` 中 `kind='assessment'` 的积压**先于** `launch` 消化完（评估是建单前置） |
| 失败判据 | `effect` 30 分钟内无下降趋势；或 trigger 长期残留 `evaluating` |
| 证据 | effect 计数时序 CSV + `SELECT disposition,COUNT(*) FROM trigger_row GROUP BY disposition` |

> **预期耗时提醒**：40 条 → 40 次串行评估（assessment 并发 1），
> 单轮 20~60 秒 → **13~40 分钟**。这不是积压，是评估串行化的必然结果。
> 判断「真积压」要看 **trigger 是否也被消费**，不能只看 effect 数字大。

### PS-08 写竞争：高频投递 + 3 worker 同时写库

| 项 | 内容 |
|---|---|
| 瓶颈 | SQLite 单连接（主进程内复用）+ WAL + `busy_timeout=5000`（`storeSchema.ts:7-11`） |
| 步骤 | ① 启动 PS-01 的 12 条（不同 threadId）<br>② 同时用**另一批 threadId**（`ps08-<i>`）每 200ms 追加 1 条，持续 60 秒（约 300 条）<br>③ 观察日志与计数 |
| 断言 | ① 日志无 `SQLITE_BUSY` / `database is locked` / `磁盘 I/O 错误`<br>② `trigger_row` 计数 == 成功投递数（200 响应数）<br>③ 无 `存储初始化失败` / `Trigger 落库失败，已跳过` 警告（`runtimeCore.ts:87,132`）<br>④ 主进程未崩溃、`GET /state` 仍可用 |
| 失败判据 | 日志出现上述任一错误；或落库数 < 200 响应数（静默丢单） |
| 证据 | 应用日志切片（`build/output-debug*.txt` 或 `%ProgramData%/YuanPlatform-Dev/logFolder/<日期>/`）+ trigger 计数比对 |

> **注意**：主进程内是**同一个 `DatabaseSync` 连接**，写竞争主要来自**同进程内的并发事务**，
> 不是多连接锁竞争。所以这条用例真正验证的是「事务边界是否正确包裹」，
> 而不是「SQLite 锁是否扛得住」。

### PS-09 重启抖动：连续 5 次 kill -9

| 项 | 内容 |
|---|---|
| 瓶颈 | `state.lock` 持有者存活检测 + 30 秒 stale 阈值（`storeLock.ts:20,118-127`）+ `executor.resume()` oldest-first |
| 步骤 | ① 用 PS-01 造出 3 张 `working` 工单<br>② `Stop-Process -Id $ready.pid -Force`（等效 kill -9，**只杀主进程 pid**）<br>③ 等 **35 秒**让锁 stale，再重启实例<br>④ 重复 5 轮 |

**必读的锁语义**（写错了会误判为缺陷）：

| 事实 | 证据 | 后果 |
|---|---|---|
| 锁文件记录 pid，持有进程存活即拒绝 | `storeLock.ts:66-81` `isProcessAlive` | kill -9 后**立即重启会拿不到锁**（pid 可能被复用，`isProcessAlive` 返回 true） |
| 存活但心跳超 30 秒也接管 | `storeLock.ts:118-127` `canTakeOver` | 所以**等 35 秒**是必需的等待，不是失败 |
| 拿不到锁 → 运行时降级 | `runtime.ts:139-145` + `compromise` | 进程能启动，但**不接管任何派发**，健康面板报 `runtime` error |

| 断言 | 内容 |
|---|---|
| ① | 每轮重启后 `SELECT COUNT(*) FROM ticket` **不减**（不丢单） |
| ② | 重启前 `running` 的派工被标 `failed`，`summary` 含 `restarted`（`executorCore.ts:386-390`） |
| ③ | `pending` 派工被重新 enqueue（`executorCore.ts:393-398`） |
| ④ | 5 轮后新投任务能正常建单（不累积损坏） |
| ⑤ | 每轮 `GET /state` 的 `restarts` 递增，`masterId` 变化 |

| 失败判据 | 含义 |
|---|---|
| 工单丢失 | 落库链路有洞（P0） |
| 5 轮后无法再建单 | 锁未释放且无法接管（>35s 仍失败） |
| 同一工单两个 assignment 同时 running | 恢复逻辑重复派发（P0） |

**证据**：每轮 `SELECT id,assignments_json,ended_json FROM ticket` 快照 + 每轮 `GET /state`。

> **可选加强**：故意在**第 10 秒**（<30s stale）重启，验证「锁拒绝 + 进程降级但不崩」这条分支——这是生产中最容易踩的场景。

### PS-10 长跑 Soak（2 小时）

| 项 | 内容 |
|---|---|
| 瓶颈 | 内存、句柄、effect 残留、WAL 增长 |
| 步骤 | ① 每 60 秒投 1 条任务（不同 threadId，共 120 条，可中途暂停）<br>② 每 5 分钟 `sample()` + 按 pid 采 RSS/句柄 |
| 断言 | ① 主进程 RSS **无单调上升趋势**（允许 GC 锯齿波动；判定口径：末值 ≤ 基线 + 150MB，且不出现连续 6 次采样递增）<br>② 句柄数不单调增长（允许小幅波动）<br>③ `effect` 每次采样都在收敛（不单调堆积）<br>④ `-wal` 大小不无限增长 |
| 失败判据 | RSS 单调上升且 2 小时翻倍；或句柄泄漏；或 effect 累积不降 |
| 证据 | `PS-10-soak.jsonl`（120 行采样） |

> **注意**：2 小时 × 120 次评估 = 120 次真实模型调用，token 成本可观。
> 若要控成本，可把投递间隔改为 120 秒（60 条），并在报告注明降级。

### PS-11 输入长度边界（500 字符截断的确定行为）

| 项 | 内容 |
|---|---|
| 瓶颈 | `preview: text.slice(0, 500)`（`httpWrite.ts:271`）；worker 只能经 `orchestrator_read` 读 `preview` |
| 目的 | 验证**截断边界的位置**符合实现，且超长不静默失败、不崩溃 |
| 步骤 | ① 投 1 条 ~400 字符任务（应完整可见）<br>② 投 1 条 ~2000 字符任务，尾部放一个独特标记（如 `NEEDLE-END`）<br>③ 投 1 条 ~150KB 任务 |
| 断言 | ① 400 字符任务：`trigger_row.preview` 完整（长度 = 400）<br>② 2000 字符任务：`preview` 长度 = 500，且**不带省略号**（裸 `slice`，不是 `clampPreview`）<br>③ 150KB：HTTP 200 正常受理（Express `json limit 50mb`），`preview` 仍为 500<br>④ 三条都不得导致进程崩溃或健康 `error` |
| 失败判据 | 超长导致进程崩溃；或 `preview` 长度与 500 不符（说明截断点被改） |
| 证据 | `SELECT id,length(preview),substr(preview,-20) FROM trigger_row` |

> **2026-12-02 实测结论（RUN-01）**：400→400、2000→500、153600→500，均 200 受理，**属实**。
> 原文曾写「以 `…` 结尾」是错的——省略号只出现在 IM 渠道的 `clampPreview`（`runtimeCore.ts:66-68`），
> 面板入口走 `httpWrite.ts:271` 的裸 `slice`。

> **这条用例测的是「边界的真实位置」，不是「能不能处理 150KB」**。
> worker 侧只看到 500 字符——这是当前实现的确定行为，**不要断言模型能读到 `NEEDLE-END`**。
> 若要断言「超长输入被明确拒绝」，需先补一个入站校验（当前不存在，见 §6）。

### PS-12 多实例并行（真正的「多工作区」）

| 项 | 内容 |
|---|---|
| 前提 | 见 §1.3/§1.4：单实例只支持单工作区，多工作区必须多实例 |
| 步骤 | ① 两个**不同 worktree** 各起一个实例（见本节末「多实例搭法」），`YUNA_DEBUG_USER_DATA` 与 CDP 端口都不同<br>② 各自 `workspace:openPath` 打开**各自** worktree（`yunaWinId=''`）<br>③ 两边各投 6 条任务<br>④ 观察互不影响 |

**多实例的三个必踩坑**（不处理则第二实例起不来或数据串）：

| 坑 | 原因 | 规避 |
|---|---|---|
| **Vite dev server 端口** | `vite.config.ts:915-921` 固定 3000、`strictPort:false` 会自动顺延，但**渲染层页面 URL 写死 `process.env.PORT \|\| 3000`**（`yunaAppWindow.ts:136`），第二实例的窗口会打开第一实例的页面 | 启动第二实例时显式设 `$env:PORT='3001'` |
| `ready` 文件互相覆盖 | 路径基于 `process.cwd()`（`debugReady.ts:11`），同 cwd 会覆盖 | 必须**不同 worktree 启动** |
| 第二 worktree 无 super-agent 代码 | 当前 `.worktrees/plugin-system` 分支**不含** `src/main/utils/aiRuntime/superagent/` | 用 `git worktree add` 从 **`vite` 分支**新建一个测试 worktree（见下方搭法） |

| 断言 | 内容 |
|---|---|
| ① | 两实例 `servePort` 不同（13114 / 13115） |
| ② | 两实例 `orchestrator.sqlite` 是不同文件，`ticket` 计数互不串 |
| ③ | 每实例各自 `running ≤ 3` |
| ④ | A 的 report 只描述 A 仓库的文件数，B 只描述 B 的 |
| ⑤ | `kill -9` 实例 A 后，实例 B 继续正常处理新任务 |
| ⑥ | 两实例的 `state.lock` 在各自 stateDir 下，互不干扰 |

| 失败判据 | 含义 |
|---|---|
| 端口冲突导致启动失败 | 端口递增失效 |
| 两实例写同一 DB | stateDir 未隔离 |
| A 的 report 出现 B 仓库文件 | 工作根串了 |
| A 崩溃拖垮 B | 进程隔离失效 |

| 证据 | 内容 |
|---|---|
| 端口 | 两个 `ready-ide.json` 的 `servePort`、两个 `config.json` 的 `LOCAL_SERVE_PORT` |
| 隔离 | 两个 DB 的计数快照、两个 `state.lock` 的 pid |
| 结果 | 两份 `report.summary` 文本对照 |

#### 多实例搭法（可直接复制）

```powershell
# 1) 从 vite 分支拉一个干净的测试 worktree（不能复用 plugin-system，它没有 super-agent 代码）
cd d:\code\me\yuan-platform
git worktree add .worktrees/sa-instance-b vite
cd .worktrees\sa-instance-b
pnpm install --frozen-lockfile   # 或用 junction 复用主仓 node_modules

# 2) 实例 A（窗口 1）
cd d:\code\me\yuan-platform\.worktrees\super-agent-harness
$env:PORT='3000'; $env:YUNA_DEBUG_CDP_PORT='9223'; $env:YUNA_DEBUG_INSPECT_PORT='9230'
$env:YUNA_DEBUG_USER_DATA='node_modules/.cache/sa-a'
$env:YUNA_DEBUG_STARTUP='ide'; $env:YUNA_DEBUG_FORCE_DEV='1'
node node_modules\vite\bin\vite.js

# 3) 实例 B（窗口 2，必须不同 PORT）
cd d:\code\me\yuan-platform\.worktrees\sa-instance-b
$env:PORT='3001'; $env:YUNA_DEBUG_CDP_PORT='9224'; $env:YUNA_DEBUG_INSPECT_PORT='9231'
$env:YUNA_DEBUG_USER_DATA='node_modules/.cache/sa-b'
$env:YUNA_DEBUG_STARTUP='ide'; $env:YUNA_DEBUG_FORCE_DEV='1'
node node_modules\vite\bin\vite.js
```

采样时用 `SA_READY_FILE` / `SA_USER_DATA` 指到各实例：

```powershell
$env:SA_READY_FILE='node_modules\.cache\yuna-debug\ready-ide.json'
$env:SA_USER_DATA='node_modules\.cache\sa-b'
```

> 收尾：`git worktree remove .worktrees/sa-instance-b`。

### PS-13 面板在压力下的表现

| 项 | 内容 |
|---|---|
| 目的 | 高频数据变化时前端不白屏、不卡死、不重复渲染 |
| 步骤 | ① 跑 PS-01 的 12 并发<br>② 用 CDP（`--remote-debugging-port=9223`）打开 Harness 六个页面，每页停留 10 秒并截图<br>③ 记录控制台错误 |
| 断言 | ① 六页均能渲染出数据（无空白区块）<br>② 控制台无 error 级报错<br>③ 执行页的工单列表与 `/tickets` 一致 |
| 失败判据 | 任一页白屏；或控制台出现未捕获异常 |
| 证据 | 六张截图 + 控制台日志切片 |

> Harness 是**独立窗口**（`yunaAppWindow.ts:797` `openYunaHarnessWindow`），CDP 里是独立 target。
> 用 `http://127.0.0.1:9223/json/list` 找到 `type=page` 且 URL 含 `harness.html` 的 target 再连。

### PS-14 同毫秒碰撞：⚠ 实测前提不成立（已改为登记项）

| 项 | 内容 |
|---|---|
| 原假设 | `objectId = human-${Date.now()}`（`httpWrite.ts:244`），同毫秒并发应幂等拒绝 |
| **实测（RUN-01）** | `Promise.all` 投 10 条同 threadId 同文本 → **10 条全 200，全部落库**；`object_id` 落在不同毫秒（…588/591/592/595/597/598/600/602/603/605），总耗时 413ms |
| **根因** | Node 单线程处理 HTTP handler，10 个请求被串行化到 17ms 窗口，`Date.now()` 天然不重复 → Trigger id 各不相同 → 幂等不触发 |
| **判定** | **该碰撞在单进程 HTTP 入口不可复现**，除非请求来自多进程写同一 stateDir（已被目录锁拦住）或客户端可传 `objectId`（当前 API 不接受） |
| 保留价值 | 作为「objectId 毫秒隔离性」的**正向验证**：确认 10 条并发各自成条、无重复入库 |

**改后的断言（正向版本）**：

| # | 断言 |
|---|---|
| ① | 10 条全 200 |
| ② | `trigger_row` 恰为 10 行 |
| ③ | `object_id` 两两不同 |
| ④ | 无 5xx、无重复入库 |

> 原「至少 1 条 400 notAdmissible」的断言作废——它基于对 Node 并发模型与 HTTP handler 串行化的错误假设。

---

## 5. 指标与判定

### 5.1 核心指标

| 指标 | 采集 | 期望 |
|---|---|---|
| `executor.running` 峰值 | `sample().executor.running` | ≤ 3 |
| queued 最长等待 | 采样时间差 | 与任务时长正相关，无异常空转 |
| Trigger 丢失率 | 投递数 vs `trigger_row` | 0（幂等拒绝不计入丢失） |
| 重复建单率 | `ticket` 数 vs 独立 threadId 数 | 0 |
| effect 收敛时间 | 首末采样差 | < 5 分钟（12 并发场景，评估串行） |
| 投递失败次数 | `sample().deliveryFailed` | 0 |
| 未投递残留 | `sample().withUndelivered` | 0 |
| 主进程 RSS 增长 | 按 pid 采集的首末差 + 趋势 | 无单调上升；末值 ≤ 基线 + 150MB |
| 主进程句柄 | 按 pid 采集 | 不单调增长 |
| 幂等拒绝率 | PS-14 中 400/总数 | 与并发度正相关，非 0 即正确 |

### 5.2 判定

| 等级 | 标准 |
|---|---|
| **PASS** | 全部断言满足 + 至少两类证据一致 |
| **FAIL** | 任一断言不满足，或出现 5xx / 崩溃 / 数据丢失 |
| **BLOCKED** | 因 §1 的未实现能力无法执行（**必须写明是哪一条**） |
| **SKIP** | 环境不具备（如缺少第二个 worktree），须写明理由 |

### 5.3 记录模板

复制 [09-test-execution-log.md](09-test-execution-log.md)，`测试阶段` 填 `PS`，用例编号用 `PS-xx`。

---

## 6. 当前不可测的压力维度（登记，不要写用例）

| 维度 | 为何不可测 | 相关技术债 |
|---|---|---|
| IM 渠道消息洪峰（真实群 20 条/10 秒） | 渠道入口实机锁冲突降级 | 需修 `channelTriggerBridge` 复用主运行时 store |
| cron 定时洪峰 | 未实现 | TD-10d |
| GitHub 事件洪峰（同一 PR 20 事件） | 未实现 | TD-10f |
| worktree 隔离下的多工单并发 | `prepareCommand` 不执行 | 设计 10 篇未落地 |
| 单实例多工作区并发 | 工作根单值且终身缓存 | TD-11 修复后仍为单根 |
| `maxWorkers` 调参压测（1/5/10） | 无写入端点 | 需补设置项 |
| Watchdog 停滞告警 | 仅常量占位 | TD-1 |
| 秒级故障注入（网络抖动/断连重连） | 无 daemon / RPC 通道 | TD-2 |
| 投机执行与交付 | 二期 | design/47 |
| **超长输入被明确拒绝** | 入站无长度校验，仅 `preview` 截断 500 字符 | 需补入站校验（PS-11 已按真实行为断言） |
| **长正文完整送达 worker** | 正文只经 `preview` 进入上下文 | 需补全文召回（design/22 Spill 未落地） |

---

## 7. 执行顺序（按成本从低到高）

| 顺序 | 用例 | 前置 | 说明 |
|---|---|---|---|
| 1 | PS-11 输入长度边界 | 单实例 | 只查 DB，几乎不耗 token |
| 2 | PS-03 同 Thread 合批 | 单实例 | 1 张单，成本最低的并发验证 |
| 3 | PS-01 → PS-02 | 单实例 | 12 张单，主压力场景 |
| 4 | PS-04 → PS-06 | 单实例 | 串行与跟进 |
| 5 | PS-05 人工动作风暴 | 单实例 | 高频动作 |
| 6 | PS-07 / PS-08 | 单实例 | effect 积压与写竞争 |
| 7 | PS-13 面板压力 | 单实例 + CDP | 前端 |
| 8 | PS-09 重启抖动 | 单实例 | 5 轮，间隔 35 秒 |
| 9 | PS-12 多实例 | 双 worktree | 需先按 PS-12 的「多实例搭法」建第二个 worktree |
| 10 | PS-10 Soak | 单实例 | 2 小时，最后跑 |
| — | PS-14 | — | **已证实前提不成立，降为正向一致性验证** |
