# 测试基建：脚本、RPC、日志、CDP

> 本文是所有测试用例的执行基础。所有命令可直接复制运行。

## 1. 启动与就绪探测

### 1.1 启动调试实例

```powershell
cd d:\code\me\yuan-platform
pnpm run start:debug:ide
```

| 端口 | 用途 |
|---|---|
| 9223 | CDP（Chrome DevTools Protocol） |
| 9230 | Node Inspector |
| 13114 | nodeServer（HTTP RPC） |

### 1.2 就绪探测

```powershell
# 等待就绪文件（最长 90 秒）
$ready = "d:\code\me\yuan-platform\node_modules\.cache\yuna-debug-userdata-ide\ready-ide.json"
$deadline = (Get-Date).AddSeconds(90)
while (-not (Test-Path $ready) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
if (Test-Path $ready) { Get-Content $ready } else { Write-Host "启动超时" }
```

**注意**（project_memory）：`electronmon` 在最新 `pnpm install` 后可能挂起（1 进程无日志）。绕过方式：直接用 `electron.exe` + 环境变量（`YUNA_DEBUG_*`）+ CLI 参数启动。

## 2. RPC 直连驱动轮次

### 2.1 基础常量

```powershell
$base = 'http://127.0.0.1:13114'
$headers = @{ 'content-type' = 'application/json' }
```

**必须用 `127.0.0.1` 而非 `localhost`**（项目规则：DoH + IPv6 优先解析下 localhost 会挂起）。

### 2.2 创建线程

```powershell
$create = Invoke-RestMethod -Uri "$base/api/ai/threads:create" -Method Post -Headers $headers `
  -Body (@{ title = 'SA-Test-01'; workspace = 'd:\code\me\yuan-platform' } | ConvertTo-Json)
$threadId = $create.threadId
```

### 2.3 发送消息（开启轮次）

**正确姿势**（project_memory）：只调 `stream/open`，它会内部自动 `beginTurn`。**不要先调 begin-turn**，否则会误入 steer 入队分支导致消息永久挂起。

```powershell
$body = @{
  topicId = "agent-session:$threadId"
  userMessage = '这个按钮的颜色不太对'
  agentSessionParams = @{ agentId = 'default'; agentType = 'default' }
} | ConvertTo-Json -Depth 5

$resp = Invoke-RestMethod -Uri "$base/api/ai/stream/open" -Method Post -Headers $headers -Body $body
```

### 2.4 回读消息

```powershell
$msgs = Invoke-RestMethod -Uri "$base/api/ai/threads:messages" -Method Post -Headers $headers `
  -Body (@{ threadId = $threadId } | ConvertTo-Json)
$msgs.messages | Select-Object role, @{N='text';E={$_.content.Substring(0,[Math]::Min(100,$_.content.Length))}}
```

## 3. CDP 驱动

### 3.1 现有脚本

| 脚本 | 用途 | 用法 |
|---|---|---|
| `scripts/cdp-driver.mjs` | 通用 CDP 驱动 | 见脚本内注释 |
| `scripts/cdp-eval.mjs` | 在页面执行 JS | `node scripts/cdp-eval.mjs "document.title"` |
| `scripts/cdp-click.mjs` | 点击元素 | `node scripts/cdp-click.mjs "<selector>"` |
| `scripts/cdp-key.mjs` | 发送按键 | — |
| `scripts/cdp-wheel.mjs` | 滚轮 | — |

### 3.2 截图

```powershell
node scripts/cdp-driver.mjs screenshot "node_modules/.cache/sa-test/TC-P3-05-eval.png"
```

### 3.3 程序化触发 React onClick（关键技巧）

**Project memory 实测**：`element.click()` 对部分按钮不触发，必须用 fiber 直接调 props：

```javascript
// 在 cdp-eval 中执行
const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('停止'));
const key = Object.keys(btn).find(k => k.startsWith('__reactProps$'));
btn[key].onClick({ preventDefault(){}, stopPropagation(){} });
```

### 3.4 等待元素出现

```javascript
// 轮询等待（避免固定 sleep）
await new Promise((resolve, reject) => {
  const t0 = Date.now();
  const timer = setInterval(() => {
    if (document.querySelector('[data-testid="ticket-row"]')) { clearInterval(timer); resolve(); }
    else if (Date.now() - t0 > 15000) { clearInterval(timer); reject(new Error('timeout')); }
  }, 200);
});
```

## 4. AI 日志分析

### 4.1 日志路径

```powershell
$logDir = "C:\ProgramData\YuanPlatform-Dev\logFolder\$(Get-Date -Format 'yyyy-MM-dd')"
$aiLog = "$logDir\ai.log"
```

**注意**（project_memory）：日期目录**无前导零**；`yuna-debug-userdata-ide/logs` 下是插件日志，`aiLogger` 不写那里。

### 4.2 常用查询

```powershell
# 查某轮的模型调用
Select-String -Path $aiLog -Pattern 'turn|model|provider' | Select-Object -Last 50

# 查工具调用
Select-String -Path $aiLog -Pattern 'tool_call|toolCall' | Select-Object -Last 30

# 查 system prompt 注入
Select-String -Path $aiLog -Pattern 'systemPrompt|inject' | Select-Object -Last 20
```

### 4.3 日志切片留证

```powershell
# 截取测试时间窗内的日志
Get-Content $aiLog | Select-Object -Last 500 | Out-File "node_modules/.cache/sa-test/TC-P3-05-ai.log"
```

## 5. 数据库查询

### 5.1 superagent SQLite

```powershell
# 用项目已有的 node:sqlite（Node 22+ 内置）
node -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.YUNA_SUPERAGENT_STATE + '/superagent.sqlite');
console.log(db.prepare('SELECT id, title, latest_report_json FROM ticket ORDER BY updated_at DESC LIMIT 5').all());
"
```

### 5.2 快照留证

```powershell
node -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.YUNA_SUPERAGENT_STATE + '/superagent.sqlite');
const rows = db.prepare('SELECT * FROM ticket WHERE id = ?').all(process.argv[1]);
require('fs').writeFileSync('node_modules/.cache/sa-test/TC-ticket.json', JSON.stringify(rows, null, 2));
" -- "T-001"
```

## 6. 模型配置检查（测试前必做）

### 6.1 确认非假 key

```powershell
# 查 provider 账户
Invoke-RestMethod -Uri "$base/api/openclaw/provider-accounts" -Method Get | Select-Object -ExpandProperty accounts
```

**假 key 特征**：`sk-cdp-...test`。若命中，需清理：
1. store 中 `yuanx-providers.json` 的 `providerSecrets`
2. `~/.openclaw/agents/*/agent/auth-profiles.json`

### 6.2 切换默认账户（如需）

```powershell
Invoke-RestMethod -Uri "$base/api/openclaw/provider-accounts/default" -Method Put -Headers $headers `
  -Body (@{ accountId = '<真实账户id>' } | ConvertTo-Json)
```

**测试后必须回滚**默认账户。

## 7. 测试脚手架建议

### 7.1 建议新增的脚本

| 脚本 | 用途 |
|---|---|
| `scripts/sa-test-harness.mjs` | 统一封装：建线程 → 发消息 → 轮询结果 → 收集证据 |
| `scripts/sa-test-assert.mjs` | 断言库：检查 DB 行/日志/页面元素 |
| `scripts/sa-test-report.mjs` | 汇总结果生成报告 |

### 7.2 Harness 骨架

```javascript
// scripts/sa-test-harness.mjs
const BASE = 'http://127.0.0.1:13114';

export async function rpc(path, body) {
  const r = await fetch(`${BASE}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  if (!r.ok) throw new Error(`${path} ${r.status}: ${await r.text()}`);
  return r.json();
}

/** 建线程并发一条消息，轮询直到出现 assistant 回复或超时 */
export async function runTurn({ text, params, timeoutMs = 180_000 }) {
  const { threadId } = await rpc('/ai/threads:create', { title: `sa-test-${Date.now()}` });
  await rpc('/ai/stream/open', {
    topicId: `agent-session:${threadId}`,
    userMessage: text,
    agentSessionParams: params ?? { agentId: 'default', agentType: 'default' },
  });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const { messages } = await rpc('/ai/threads:messages', { threadId });
    const last = messages.at(-1);
    if (last?.role === 'assistant' && last.status !== 'streaming') return { threadId, messages };
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('turn timeout');
}
```

### 7.3 断言骨架

```javascript
// scripts/sa-test-assert.mjs
import { DatabaseSync } from 'node:sqlite';

export function db() {
  return new DatabaseSync(`${process.env.YUNA_SUPERAGENT_STATE}/superagent.sqlite`);
}

export function expectTicket(id) {
  const row = db().prepare('SELECT * FROM ticket WHERE id = ?').get(id);
  if (!row) throw new Error(`ticket ${id} not found`);
  return row;
}

export function expectLog(pattern, lastN = 500) {
  const dir = `C:\\ProgramData\\YuanPlatform-Dev\\logFolder\\${new Date().toISOString().slice(0, 10)}`;
  const text = require('node:fs').readFileSync(`${dir}\\ai.log`, 'utf8');
  const lines = text.split('\n').slice(-lastN).filter(l => l.includes(pattern));
  if (!lines.length) throw new Error(`log pattern not found: ${pattern}`);
  return lines;
}
```

## 8. 执行前检查清单

- [ ] 调试实例已启动且 ready
- [ ] 使用真实 provider key（非假 key）
- [ ] stateDir 已隔离（`YUNA_SUPERAGENT_STATE` 指向测试目录）
- [ ] 测试仓库可写
- [ ] 测试 IM 群机器人已加入
- [ ] 白名单已配置（1 个在内 + 1 个在外）
- [ ] 证据目录已创建 `node_modules/.cache/sa-test/`
- [ ] 日志路径已确认

## 9. 常见陷阱（来自 project_memory）

| 陷阱 | 规避 |
|---|---|
| `localhost` 解析挂起 | 一律用 `127.0.0.1` |
| 先 begin-turn 再 stream/open → 消息永久挂起 | 只调 stream/open |
| HMR 后 wrap shell 看不到调用 | 用效果级验证（查 DB/日志） |
| `element.click()` 不触发 React onClick | 用 fiber 的 `__reactProps$` |
| 假 key 遮蔽真实 key | 测试前清理假 key |
| 日志目录带前导零 | 用 `yyyy-MM-dd` 无前导零 |
| 3 并发跑 typecheck 会 OOM | 重型检查串行 |
| WCO 预留空白 | 不用 titleBarOverlay 相关断言 |
