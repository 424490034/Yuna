# ide-kernel-latency-cache · 实测 evidence

> 环境：IDE debug 实例（`start:debug:ide`，CDP 9340 / Inspector 9341 / nodeServer 13114），
> 工作树 `D:\code\me\yuan-platform-ide-tools`，基线 `2d0879bc` + 本轮未提交改动。
> 采样模型 `deepseek-v4.1-flash`，窗口 200000，`YUNA_CHAT_LATENCY_TRACE=1`。

## 1. 冷启动一轮（只回复 OK）

| 指标 | 值 |
|---|---|
| 端到端 | 13261 ms |
| TTFT | 13254 ms |
| request span | 8625 ms |
| stream span | 6 ms（1 个增量） |
| assemble | 896 ms（42 tools，system 107188 chars，first-build） |
| contextBuild | 133 ms（level none，history 1） |
| tokenize prefix | 132 ms |
| tokenize history | 0 ms |
| send.entry | 195 ms |
| send.persistUser | 189 ms |
| send.dispatch | 4 ms |
| provider usage | input 45519 / output 3 / cacheRead 0 / hitRate 0 |

结论：冷启动主要耗时在 request（8.6s）与 assemble（0.9s）；contextBuild/tokenize 均 <150ms。

## 2. 同线程第二轮（再回复 OK）

| 指标 | 值 |
|---|---|
| 端到端 | 13449 ms |
| TTFT | 13411 ms |
| request span | 6856 ms |
| stream span | 37 ms（1 个增量） |
| assemble | 820 ms（42 tools，first-build） |
| contextBuild | 127 ms（history 3，meterUsed 45549） |
| tokenize prefix | 124 ms |
| provider usage | input 45671 / output 3 / cacheRead 5504 / hitRate 12.05% |

缓存计数（本轮增量）：

```json
{
  "tokenizer": { "hit": 3, "miss": 9, "evict": 0, "invalidate": 2, "skip": 16 },
  "message": { "hit": 0, "miss": 2, "evict": 0, "invalidate": 0, "skip": 2 },
  "stablePrefix": { "hit": 0, "miss": 1, "evict": 0, "invalidate": 0, "skip": 0 },
  "readFile": { "hit": 0, "miss": 0, "evict": 0, "invalidate": 0, "skip": 0 }
}
```

结论：tokenizer 估算缓存已生效（hit 3 / miss 9，skip 16 为超长文本）；message memo 仍以 miss/skip 为主；stablePrefix 首次构建 miss；provider prompt cache 已命中 5504 tokens（12.05%）。

## 3. 工具优先轮（连续两次 read package.json）

| 指标 | 值 |
|---|---|
| 端到端 | 13869 ms |
| TTFT | 13864 ms（首事件 tool-call，修复后仍记录真实首个 text-delta） |
| request span | 4534 ms（首事件 tool-call，`firstEventKind=tool-call`） |
| stream span | 3765 ms（2 个增量） |
| toolRound | 15 ms（read，结果 225 chars） |
| provider usage | input 142716 / output 173 / cacheRead 140288 / hitRate 98.3%（上一轮） |
| stablePrefix | hit 0 / miss 1（本轮冷启动） |
| readFile | hit 0 / miss 0（原生 read 不经 ideReadFileCache） |
| tokenizer | hit 4 / miss 17 / invalidate 3 / skip 20 |
| message | hit 0 / miss 6 / skip 10 |

结论：
- 第二次读取同一文件时模型走的是 IDE 原生 `read`，不是自建 `read_file`；`ideReadFileCache` 只接在自建 `read_file` 路径，原生 `read` 不经该缓存，因此 readFile 计数为 0。
- 工具显示同一快照 tag（288F），说明原生 `read` 结果本身在 IDE 侧被复用；但本地统计未覆盖该路径，属于后续接线项。
- 首事件为 tool-call 时 TTFT 记录缺陷已修复并复测：request 先以 `firstEventKind=tool-call` 收口（4534ms），后续首个 text-delta 仍通过 `markFirstToken('text-delta')` 记录真实 TTFT（13864ms），stream 3765ms。

## 4. 当前判断

1. 阶段打点已覆盖 send.entry/persistUser/dispatch、turn.assemble/contextBuild/tokenize/request/stream、toolRound/persist；`chat:latencyMetrics` 可查询 last/recent。
2. tokenizer、message、stablePrefix、read_file 四类缓存计数已接入（B1/B2/B3/B6）；provider cacheRead/cacheWrite 已有 usage 口径（B4）。
3. 待办：B5 设置页用量面板的会话级 hitRate/cachedTokens 展示；原生 `read` 是否接入本地结果缓存需单独决策（涉及 IDE 编辑器未保存缓冲区语义，不能简单按磁盘 mtime 缓存）。
4. 待复测：修复 tool-first TTFT 后重跑同一工具轮，确认 `ttftMs` 不再为空。

## 5. 复现命令

```powershell
# 启动调试实例后，在主进程注入开关
process.env.YUNA_CHAT_LATENCY_TRACE='1'
process.env.YUNA_CHAT_LATENCY_SAMPLE='1'

# 查询最近轮次
POST http://127.0.0.1:13114/api/ide/chat/rpc
{ "action": "chat:latencyMetrics", "args": [{ "threadId": "<threadId>", "limit": 5 }], "yunaWinId": "<winId>" }
```
