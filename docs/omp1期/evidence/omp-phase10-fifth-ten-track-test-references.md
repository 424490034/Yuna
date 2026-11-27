# 第十期第五轮（部分）：上游测试与夹具参照（MCP host、RPC/session、tools、auth/catalog）

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：只读并行调研（本轮为测试套件参照专项，与第四轮升级准备流水线并行推进）。
> 用途：为 P10-02/03/04/09/13 与工具面同步产出验收用例设计参照。

---

## 1. MCP host 测试套件（P10-09 参照）

**套件清单**（packages/coding-agent/test/mcp-host/）：upstream-probe（stdio era 探测：modern/legacy 判定、initialize-first、退出码、超时）、upstream-modern-peer（modern peer 全契约）、upstream-legacy-peer（discover 补全/字段剥离/roots/订阅去重）、upstream-stdio（spawn 解析）、upstream-http（HTTP era 探测/era 缓存/handshake-era 会话/header 编码）、upstream-sse（2024-11-05）、upstream-header-policy、local-host（McpEraResolver）、endpoint-{lifecycle,requests,subscriptions}、integration-{local,daemon,reexec}、link-{client,transport,manager,recovery,deadline}、scripted.ts（全内存装置）、fixtures/*mcp*（16 个：modern/strict/instructions/cancellable/progress/notifications/resources-no-templates/side-effect/delayed-tool/many-tools/readiness/lazy-loader/flaky-http/hang-during-init 等）。

**四组深读**：
- **A 组 upstream-probe（7 用例）**：modern 判 modern 且断 supportedVersions/instructions/cacheScope=public、进程无残留；handshake-era（instructions-mcp）判 legacy 且由 initialize 拼 discover（ttlMs=MCP_LEGACY_TTL_MS/cacheScope=private/_meta.serverInfo）；**strict-mcp 必须先 initialize 才不退出**；-32601 仍判 legacy；退出码/stderr 进 MCPTransportError；静默 300ms 超时并杀进程。
- **B 组 era 判定**（upstream-http 508-655）：discover modern→不发 initialize 且 Mcp-Method 头；只列 legacy→回退 initialize；-32022 矩阵（列本 revision→modern 不回退；future/旧/malformed→modern；422 状态码也按 body 回退；纯 400→回退+DELETE session）；401 auth challenge 原样透传不猜 era。era 缓存（657-792）：v1 迁移重探测保留 results；缓存 modern 被拒→后台重探期间原错误返回、下次走 legacy；重探仍 modern/失败→保持原 attachment；McpEraResolver dispose/abort/过期重探语义。
- **C 组 acp-config（370 行，9 用例）**：list 合并 project/user 展示四态（shadow/forced/denied/enabled）；test 仅连有效启用 server；project 配置关闭时 project 条目不复活；disable 清 enabledServers 强启用；enable 清 disabledServers；**disable 只写 user 配置、project 文件字节不变**；外部 opencode.json 条目循环恢复。
- **D 组 insufficient-scope（214 行，5 用例）**：403→authHandler 收 challenge、换 token 重连、重试成功（toolCalls=2）；拒绝授权→403 isError 不重试；新 token 仍缺 scope→每调用一次 step-up；非 insufficient_scope 不触发授权；**scope 并集 granted+advertised+challenged 合成**。

**夹具复刻要点**：stdio 夹具为独立 bun 脚本（readline NDJSON-RPC；strict-mcp 核心=未 initialize 收到其他请求→stderr+exit(1)）；测试壳 upstream-support（stdioSpec/realDeps 记录 pids/isAlive 探活）；HTTP 夹具 Bun.serve 内嵌 JSON-RPC 路由；本仓需等价 stdio 子进程夹具（strict/modern/instructions/cancellable 四个）+ 进程回收探活 + HTTP 内嵌 server + 临时目录配置写入还原。

**验收用例表**：A：strict 探测（era=legacy、initialize 拼 discover、无进程残留）；modern 探测（字段精确）；失败路径（exit code+stderr 入 transport error）。B：HTTP modern（不发 initialize）；legacy 回退；-32022 矩阵；era 缓存三态。C：list 四态；test 过滤；开关写回（user-only）。D：403 step-up 成功链；拒绝/非 scope/仍缺 scope；scope 并集。

---

## 2. RPC/session 测试套件（P10-04 参照）

**清单**：test/rpc-queued-message.test.ts（RPC 级队列：remove/promote、abort_and_restore_queue、abort_and_deliver_queue、resume，spawn fixture 实测）、agent-session-queue-update-events（queue_update 快照契约）、agent-session-queued-steer-delivery（steer/follow-up 永不滞留）、agent-session-prompt-abort-race（abort 竞态）、agent-session-checkpoint-rewind-branch（rewind 分支重建）、rpc-client-session-events/rpc-session-events（事件转发）、transcript-rewind-truncation/rewind-selector/rewind-page-native。

**深读要点**：
- **中断+排队→后台化**：fixture script（hold/until-steer/live-steer）暂停模型调用，steer+followUp 排队，abort 后返回 {steering,followUp} 并清空队列，断言 stopReason:"aborted" 带 USER_INTERRUPT_LABEL、后续 prompt 前无人重放被撤回项；abort_and_deliver_queue 断言中断后以排队输入续跑；resume 断言"prompt 先于 resume 发出则投递该 prompt"。
- **队列项保留展示**：快照与 get_state 精确互为镜像；claimed steer（liveSteered:1）在归一化/prepare 期间不闪现为空；投递中 follow-up 在落盘前保持列出（recordedWhenUnlisted）；相邻两次 update 必不相等；快照字符串回传 remove 必移除。
- **rewind**：对 streaming prompt 执行 edit rewind，排队 steer/followUp 不投递到被编辑 turn，上下文仅含 replacement；checkpoint 分支重建历史、report 只入上下文一次、resume rehydrate。

**夹具两层**：进程内（createMockModel 脚本化 + SessionManager.inMemory() + Settings.isolated() + AuthStorage(:memory:) + Promise.withResolvers 门控，纯 TS 复刻成本低）；RPC 端到端（Bun.spawn fixture + RpcClient 包装器；本仓非 Bun 环境需改 node child_process + 行解析，成本中高）。

**验收用例表**：流式中 remove/promote；queue_update 快照镜像；abort_and_restore_queue（返回全部排队项+标记中断+不重放）；帧限截断（imagesDropped/oldest-first）；abort_and_deliver_queue/resume；liveSteered 生命周期（claim→listed→interrupt 撤回/run 结束恢复）；abort 竞态；steer 不滞留；rewind 编辑流；rewind 分支 rehydrate；RPC 事件转发。

---

## 3. tools 测试套件（P10-13 与 task 容错参照）

**清单**（test/tools/ 关键）：ask.test.ts（31 用例表单契约）、ast-grep.test.ts（nextSkip 分页）、bash-* 11 个（拦截器/PTY/cd/worktree/apply-patch）、computer*.test.ts、task-agent-capabilities/task-async-fallback/task-repair-args、wait.test.ts+wait-structured、read-* 20 个、grep-* 9 个、approval*/tool-command-approval-gate/output-caps/schema-validation；test/modes/components/：tool-execution(.background-task)、assistant-message-*、树选择器系列。

**深读**：
- **task 守卫链**：终态落点 test/ui/tools/task.test.ts 首用例"a saved task result without results paints the cancellation text"——abort/合成路径 result 仅含 content 无 details.results，断言渲染含 "Tool was not executed"、home 路径缩短 `~/`、`\t` 清洗；task-nested corpus 双渲染快照。
- **ask 非阻塞提交**（19.2.0）：test/ui/forms/html-form-model.test.ts:48——required/pattern 违规只标记 error 不阻断 Submit，`onSubmit({name:"",code:"abc"})` 仍带非法值发出。
- **bash movedCwd/errexit**：bash-executor.test.ts 用 mock resolve {movedCwd:false,errexit:false} 断言中断后持久会话恢复、超时/并发不污染 owner；bash-cd-root 断言 leading `cd /` 时 details.cwd 为根+cdSeparator；bash-failure-result 断言 exitCode 1 minimized 不抛。
- **ast-grep nextSkip**：106 匹配、skip:50.9 归一化断言 details.nextSkip=100、limitReached=true、模型文本含 "skip=100"、TUI 双侧提示。

**本仓回归用例表**：task（无 results 不崩溃/清理文本/~/缩写）；ask（违规回车提交仍发出、表单打开排队消息不取消回合 tools/ask.test.ts:321）；bash（abort 恢复/movedCwd 透传/leading cd/失败 minimized）；ast_grep（小数 skip 归一化）。

---

## 4. auth/catalog 测试套件（P10-02 参照）

**清单**（packages/ai/test/）：anthropic-oauth（登录/refresh 协议对齐）、oauth-definitive-failure（终局分类器：400/401 死、403/429/5xx/网络瞬态不杀）、auth-storage-oauth-refresh-race（刷新竞态全集：CAS/lease/peer rotation/401 recovery）、oauth-refresh-budget-keeps-rotated-token（超时预算内已轮换 token 必须回灌）、oauth-refresh-abort-no-block、auth-broker-refresher/backoff、auth-storage-transient-refresh/refresh-skew（60s skew 提前+并发合并）、auth-storage-force-refresh-rotate（401/usage/org-policy 轮换软 block 全矩阵）、auth-storage-oauth-account-select、auth-storage-service-tier。

**深读**：invalid_grant→判死；**invalid_grant+account_on_hold→不判死**；401 invalid_client→不判死（防文本启发式误杀）；invalid_scope 400→去 scope 重试一次（两笔请求体断言）；org 拒绝 7 天隔离（force-refresh-rotate:1285，session 重开不复用，now+7d+1 恢复；generic permission_error 不隔离）；mergeRefreshedCredential 四分支（未存不设/可延长不延长/可缩短取短/缺失保留）。

**fast tier**：tier 请求只路由有 entitlement 账号；关闭 tier 留原账号；tier 账号超额其余接管并标记不可用；订阅+API key 混合仅 key 能服务 fast；被拒 key 靠边直到 re-arm。

**catalog**：codex-discovery（多账号 union、凭据被拒跳过保留 bundled、service_tiers 按 gate 发现 Ultrafast、缓存 schema 版本）、discovery-null-limits、openrouter-discovery（失败保留 bundled roster、key 隔离缓存）。

**P10-02 验收用例表**：① refresh 成功回灌（race:581）；② peer 已轮换（race:51,1019）；③ CAS disable 竞态（race:111）；④ 超时但交换已完成（budget:35）；⑤ 终局失败软删+事件 1 次（race:177）；⑥ disable CAS 丢失不误杀（race:850）；⑦ invalid_scope/暂态保留凭据（anthropic-oauth:142+transient:71）；⑧ 并发合并仅 1 次交换（race:349）；⑨ org 7 天隔离（rotate:1285,1348）；⑩ refreshExpires 只缩不延（anthropic-oauth:130）。

---

## 5. R5-5：packages/agent 测试套件（P10-06 参照）

**清单**（57 文件）：agent-loop（DSML 泄漏/developer/toolCall 解析）、agent（abort/detach/transformer）、otel（span 属性/service_tier/父子）、remote-compaction（V2 流式/headers/缓存键）、soft-tool-requirement（tool_choice 升级/satisfies/通知）、compaction-* 13 个、handoff/branch-summarization/run-summary、live-steering/pause-gate/speculative-*、proxy-*/instrumented-* 等。

**新增场景**：
- **DSML 泄漏切断**（agent-loop）：DeepSeek/OpenRouter 泄漏 `</｜DSML｜parameter>` 落入 JSON 参数值，断言 executions=切割后命令、刻意引号包裹 DSML 保留、无 developer 消息。
- **detachSignal 优先于 abort**（agent.test.ts +42）：tool 同时监听 steeringSignal/abort，`abort("Interrupted",{detachTools:true})` 下 steeringSignal 先 abort，断言 toolResult isError:false、content="detached"。
- **gen_ai.response.model**（otel +62）：路由模型 group/fast 第 1 turn served=kimi-k3 → ResponseModel=kimi-k3；fallback 提升 → ResponseModel=claude-fallback（e95742ec/ae502191）。
- **soft-tool-requirement（+129）**：unsatisfiedNotice（resultText 含宿主 notice 而非"再调 bash"，下一 turn toolChoice 强制）；AgentLoopError（stopReason='error' + errorFromAgentLoop=true，peek 不执行）；abort 应答防泄漏执行（replaceMessages+continue 后 peekRuns=0、resolveRuns=1）；Harmony 重试复用 hard tool choice。

**P9-11/P9-12 验收参照表**：DSML 切割/引号保留 → agent-loop"cuts leaked DSML"；detach 优先 → agent"lets a running tool detach before a detaching abort"；served model 上报 → otel"reports the model a router served"；fallback 提升 → otel"reports a promoted fallback model"；压缩 header 归一（session-id 有值、session_id undefined）→ remote-compaction；unsatisfiedNotice/AgentLoopError/abort 应答 → soft-tool-requirement 三用例。实现锚点：AgentLoopError agent-loop.ts:178、unsatisfiedNotice 注入 :1475、抛出点 :1795、steeringSignal :3811。

---

## 6. R5-6：session/vcs/commit/archive 测试（P9-13 参照）

**清单**：commit-selective-flow.test.ts（41 用例主套件：草稿→选择→提交全链路）+ attribution/journal/prelude/preview/shell 五个配套；commit-execute/split-hunk-validation/split-lock-file-pairing/conventional；git-active-context/linked-worktree/reftable；archive-prelude（projects/sessions/prompts/recaps/search/messages/transcript/activity）+ archive-write-concurrency。

**selective commit 深读**（64df5e86f34+27572fe3d9e）：真实 index.lock 占用 250ms→等待对账成功且 indexNotes 空、用户 staged 原样保留；锁不释放→HEAD/索引零变更报 "shared index"；gitlink 子仓 HEAD 变更拒绝且父仓不动；草稿按 MAX_TEXT_BYTES 分块、**1000 个未跟踪文件 heapStats 断言保留内存<20MB**；七类夹具（二进制字节级/latin1/>4MiB/LFS pointer+eol/added 按草稿字节/草稿后改文件按捕获时提交/newer commit 冲突拒绝未变放行）；`git add -A` oracle 树 SHA 等值比对；空仓库首提交/无 journal 区分空选择。

**archive 场景**：budget 100k 全量→500 压缩分级（thinking/call/result→omit，保首尾 turn、中段丢弃标记、失败调用保留✗）；turns=-1/[1,2]/since 变焦；search 三源、tool 输出不索引、词前缀+多词同一文本；activity 按 tool/正则/失败过滤。

**P9-13 验收参照**：① 持锁释放后对账成功/持锁拒绝零变更；② 六类草稿字节=提交树；③ 草稿后变更按捕获时提交；④ newer commit 冲突拒绝；⑤ 大文件内存上限断言；⑥ 空仓库/空选择区分。

---

## 7. R5-7：LSP/daemon 测试（P9-10/P10-16 参照）

**清单**：lsp/watched-files.test.ts（真实 fs.watch：glob/批量去重/目录移动/node_modules 跳过/inotify 预算/ENOSPC/回声抑制）、lsp/idle.test.ts（isIdleClient ±1ms/settle 刷新）、lsp-regressions（30+ 场景）、lsp-{batching,diagnostics-dedup,diagnostics-freshness}；daemon/lsp-module.test.ts（真实 daemon+fake LS：缓存 initialize/并发双实例/身份隔离/断连 didClose/迟到响应隔离/帧分片重组/超时启动收割 launcher+后代/失败 open 释放 reservation）、daemon/lsp-acquire-disconnect、daemon/proc-units、daemon/provider-slots-module.test.ts（跨进程槽位）、daemon/unit-lifecycle.test.ts（lease 宽限）。

**深读**：a007ea07a1——超时启动断言 launcher 属主 pid、错误含 "timed out"、launcher 及后代被收割、失败 open 后 reservation 释放下次得实例 0。340c821349——外部持续写文件转发到达但 lastActivity 不变，60s 窗口内仍判 idle。inotify——预算 3 浅层优先恰好 3 个 watch；ENOSPC mock 后保留半量（含 root）停增；unregister 归还；包/对象目录 ≤4。provider-slots——FIFO、高 limit 插队、tunnel 关闭归还、abort 撤队、unit 重启保留在途计数、无 daemon 直通。lease 宽限——断连后 leases=0 但 state=running、idleAt≥关闭+宽限、宽限内重连 adopt 同 pid 同 generation；释放最后 lease 立即 idle；persist 越过宽限；detach 化 unit 跨崩溃存活可 retake。

**验收参照表**：P9-10 四件套（预算浅优先/ENOSPC 减半含根/注销归还/排除域 ≤4）；P10-16（空闲复用 initializeCount=1/身份隔离/断连清理/启动失败隔离/槽位 FIFO+崩溃归还/lease 宽限 adopt）。

---

## 8. R5-8：web/browser/computer 测试（fetch 升级与 relay/computer 回归参照）

**清单**：fetch-http-status（bot wall 判定）、fetch-jina-stall（超时回退/鉴权）、fetch-trafilatura、fetch-alternates（备选取舍）、fetch-binary-dispatch（zip/sqlite/notebook）、fetch-markup-tokens、fetch-collapsed-sections、fetch-navigation-gate、fetch-raw-mode、fetch-url-selectors、fetch-user-agent-retry、fetch-special-handler-settings、browser-readable；browser-relay-server/-detach（Chromium 实测强制脱离恢复）/-tab-isolation、relay-groups/relay-link、browser-tern-dom/-wire/-tab/-adopt/-kind；computer.test.ts（prelude/worker/协议全家桶）+ agent-session-computer-turn/-escape-resume。

**深读**：ReaderOutput 契约（kind: page|blob|failed + url/content/format/contentType/title/strategy/verdict/wall/notes/truncated/mime/extension/status）；测试经 ReadTool details.method/notes/finalUrl 断言：wall→notes 含 "Blocked by bot protection (Cloudflare)"、403 challenge 不发远程、200 challenge 判 blocked/jina、:raw 直返、204=成功 503=failed。relay-groups（ungroup）：保存式 tab 组模拟——ungroup 最后 tab 删 saved 组、关组保留 saved；三轮开关后 savedTitles()==[]；他 tab 仍在保留 "omp" 组；用户自建 "research" 组不删。computer takeover 四模式矩阵（computer.test.ts L4722+ describe "opt-in modes"）：未设=fallback；foreground 窗口在前→takeover、在后/元素/desktop→background；always 全 takeover（desktop 除外）；**模型显式传 takeover:true 在 foreground/always 报错含 "omp decides...nothing was sent"，fallback 透传**；后端不支持一律 background；无能力时 prelude 不展示选项。

**本仓参照表**：fetch 升级验证（wall 判定三态/远程回退链/alternates 取舍/二进制分派/head 元数据保留）；relay 回归（ungroup 三场景/detach 恢复文案/tab 生命周期 persist）；computer 回归（takeover 四模式矩阵+无能力降级+显式选项拒收/锁屏通知/watchdog 不串扰）。
