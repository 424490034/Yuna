# P3-01：worker staging 构建与兼容验证

> 由 `scripts/verify-worker-staging.ts` 生成；staging 位于系统临时目录，不进入仓库。

## 1. 环境

| 项 | 值 |
|---|---|
| 平台 | win32-x64 |
| Bun | 1.4.5 |
| 生成时间 | 2026-11-22T06:11:49.888Z |
| 主验证版本 | 19.0.1 |

## 2. 主验证阶段

| 阶段 | 状态 | 说明 |
|---|---|---|
| prepare | pass | staging 19.0.1 |
| install | pass | @oh-my-pi/pi-coding-agent@19.0.1 |
| natives | pass | pi-natives,pi-natives-win32-x64 |
| build | pass | ide-tool-worker.js (32.42 MB) |
| handshake | pass | version=19.0.1 tools=31 ping=true |
| native-call | pass | hash=8DB0 diff=2 |
| daemon-entry | pass | daemon/server |

## 3. 握手与 RPC

- 版本：19.0.1
- ping：通过
- 工具数：31
- 工具：read,security_scan,bash,edit,ast_grep,ast_edit,ask,debug,eval,github,glob,grep,find,lsp,checkpoint,rewind,context_notes,new_context,task,wait,todo,web_search,write,memory_edit,retain,recall,reflect,learn,manage_skill,browser,computer

## 4. pi-natives

- 包：pi-natives,pi-natives-win32-x64
- hashline 哈希：8DB0
- diff 变更段数：2

## 5. 回退验证

- 版本：18.20.2
- 握手版本：18.20.2
- ping：通过

## 6. 阻断探测

- 版本：19.1.0
- 状态：blocked
- 首个断点：browser-relay/extension/messages 发布包缺失
- 错误：error: Cannot find module '../../../../../browser-relay/extension/messages'

## 7. 说明

- staging 采用源码镜像，保留 `worker` 对 `aiRuntime/ide/browser/v2` 与 `shared` 的相对路径。
- 生产 `scripts/bundle-ide-tool.mjs` 仍按扁平 staging 拷贝，未包含上述兄弟目录；重建生产 worker 前需补齐，否则会报模块解析失败。
- 本次未改动生产 `build/ide` pin、lock 文件或任何构建产物。

## 8. 复现

```powershell
pnpm verify:worker-staging -- --bun <path-to-bun-1.4.5>
```

