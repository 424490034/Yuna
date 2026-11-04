# IDE 工具差距矩阵（检索 / 文件 CRUD / 浏览器 / 桌面）

> 性质：第 1 阶段调研报告，不含代码改动。参考侧统称「参考实现」，不指向任何具体仓库。
> 证据口径：当前仓库以「注册与执行面 + 工具目录 + 现有测试」三面取证。

## 一、结论摘要

- 四块能力均已落地，无 P0 缺口。
- 审批门、只读分档、超时预算、独立 worker、输入安全守卫等能力已强于参考实现的文档承诺。
- 真实差距集中在两处：**write 缺会话级 read-before-write 约束**、**grep 缺上下文行参数**。
- 次要差距：find 缺结果数参数（已补齐）；浏览器 console/errors 已补为一等动作；检索/超时守卫缺直接测试。
- 明确已存在、不要重复实现：`edit` 的 `replace_all`（`ideChatService.ts:8781`）、`read` 的行选择器、`glob` 的窗口截断。

## 二、差距矩阵

| 能力域 | 参考实现行为 | 当前实现行为 | 差距/风险 | 证据（当前仓库 file:line） |
|---|---|---|---|---|
| grep·上下文 | 命中默认带前 1 行、后 3 行上下文 | 支持 `context/before/after`，未显式传参时采用前 1 行、后 3 行默认值，显式 0 可关闭 | 已对齐 | `grepRgArgsCore.ts:30-40,237-250`；`searchRgCore.ts:260-268` |
| grep·上限与守卫 | 文档未承诺完整护栏 | 命中总量 2000、单文件 4MiB、扫描文件 200000、rg 30s、收尾 10s，超限显式 INCOMPLETE | 已覆盖；**缺直接测试** | `grepRgArgsCore.ts:25-31`；`ideChatService.ts:6199-6203,6386-6399` |
| glob·窗口 | 按时间排序返回 | 每根字典序窗口 400 → mtime 排序 → 上限 100，输出头保留全量计数并附截断提示 | 已覆盖，有测试 | `workspaceToolsCore.ts:21-24,256-279`；`__tests__/ideToolSetGlobWindow.test.ts:137-166` |
| glob·零命中 | 给相近路径建议 | 字面路径无命中给模糊候选；通配模式不产建议 | 已覆盖，有测试 | `__tests__/ideToolSetSearchIntegration.test.ts:119-130` |
| find·结果控制 | 支持结果数参数 | 语义检索已注册；仅 `query/grep_keywords/path`，无 `max_results`；内部展示 12 文件/3 区间，扫描行上限 200000 | **P2** 结果数不可控 | `ideChatService.ts:6413-6435`；`findToolCore.ts:30-60` |
| find·超时 | 有墙钟预算 | 20s 墙钟 + 外部 AbortSignal；超时尾注 INCOMPLETE | 能力在位；**缺直接测试** | `findToolCore.ts:29-30,330-335,505-507` |
| read·行选择 | 偏移/行数读取、截断保护 | hashline 选择器（`:N-M`/`:-N`/`:raw`/`:conflicts`）+ 快照 TAG + 截断 footer + 多源读取 | 已覆盖且更强 | `ide-tool-catalog.json:2-17` |
| write·写保护 | 覆盖既有文件前要求先读 | `path/content` 直写；新文件/既有文件均无会话级 read-before-write；有审批门/截断投影/selector 守卫，但非读前置约束 | **P1** 盲覆盖风险 | `ideChatService.ts` write 注册与执行段；`ide-tool-catalog.json:19-36` |
| edit·替换模型 | 唯一匹配 + 全量替换 | hashline 主路径 + 普通 old_string 兼容路径，已支持 `replace_all` 且无标记时多命中报错 | 已覆盖，无需改 | `ideChatService.ts:8757-8918` |
| browser·动作面 | 一等 console/errors 读取 | `open/close/tabs/run/call` 之外新增一等 `console/errors`（捕获选项 level/since/limit/clear，内部翻译为上游 call 链）；只读分档与审批摘要同步 | 已补齐 | `capabilityToolCatalog.ts`；`browserCapabilityTool.ts`；`capabilityToolSchemas.ts`；`capabilityToolsCore.ts` |
| browser·安全 | 文档未承诺域白名单 | `allowed_domains` 请求域白名单；拒绝本机 shell 路径/私网 CDP；只读模式整体剥离 | 已覆盖且更强 | `capabilityInputGuard.ts:94-98`；`chatModeCore.ts:43-44` |
| computer·隔离 | 单进程/无头说明 | 独立 Bun worker + 监督器（启动/能力/关闭超时、崩溃重启）；`capabilities/call/run/close` | 已覆盖且更强 | `computerDesktopSession.ts:8,24,118-120,160-171` |
| computer·只读 | read_only 提示语义 | 固定只读白名单 + 根/窗口/元素三层方法分档；未知方法按执行类 | 已覆盖且更强 | `computerActionPolicy.ts:19-21`；`__tests__/capabilityToolsCore.test.ts:37-76` |
| 压缩恢复 | `checkpoint` + `rewind(report)` 上下文回收 | 已补 `checkpoint(goal)` 开启检查点；`rewind(report)` 反查锚点、回退并用报告替换探索记录，`targetMessageId` 旧入口保留 | 已补齐 | `checkpointStateStore.ts`；`checkpointAnchorCore.ts`；`ideChatService.ts` rewind 工具段；`chatRpc.ts:rewindThreadToCheckpoint` |
| 双能力审批 | 文档未承诺逐次审批 | 执行类默认逐次询问，规则引擎可 deny/allow，无交互上下文 fail-closed | 已覆盖且更强 | `ideChatService.ts:4961-4968,11285-11402` |

## 三、首批 5 个改进点（收益/风险排序）

1. **write 增加 read-before-write 约束（P1）**
   - 目标：`ideChatService.ts` write 注册处，复用 `ideReadFileCache`/seen-lines。
   - 行为：目标文件已存在且本会话未 read 过 → 返回可读错误引导先 read；新建文件不受限。
   - 验收：未 read 直写既有文件报错；read 后成功；新路径直写成功。

2. **grep 增加上下文行参数（P1，已落地并对齐默认值）**
   - 目标：`ideChatService.ts` grep 注册/执行、`grepRgArgsCore.ts`、`ide-tool-catalog.json`。
   - 行为：新增 `context`/`before`/`after`；未传参时默认前 1 行、后 3 行，显式 0 关闭，`context` 同时作用于两侧。
   - 验收：临时文件多行命中断言含上下文；默认值与显式 0 均有测试。

3. **find 增加 max_results（P2）**
   - 目标：`ideChatService.ts:6413` find 注册、`findToolCore.ts`。
   - 行为：默认 20、上限 50；超出附截断提示；描述明确“实时扫描、不建索引”。
   - 验收：超量目录命中数 ≤ 上限且尾部提示；无参默认不变。

4. **浏览器 console/errors 一等动作（P2，已落地）**
   - 目标：`browserCapabilityTool.ts`、`capabilityToolCatalog.ts`、`capabilityToolSchemas.ts`。
   - 行为：新增 `action: "console" | "errors"`，支持 `level/since/limit/clear`；内部翻译为上游 `call` 链，保持只读分档。
   - 验收：动作枚举、翻译链、只读判定、审批摘要与提示词资源均有测试；定向 jest 全绿。

5. **补齐检索守卫直接测试（P2，已落地）**
   - 目标：`searchRgGuards.test.ts`（文件数上限、命中额度截断、取消收尾、路径级告警分类）与 `findTimeout.test.ts`（1ms 覆盖触发超时，断言 INCOMPLETE）。
   - 说明：`find` 新增内部 `timeoutMs` 覆盖入口，缺省仍为 20s；grep 30s/10s 定时器与运行层共用同一条 abort 收尾路径，已由取消用例覆盖。
   - 验收：定向 jest 全绿，不依赖真实长等待。

## 四、已覆盖、无需改

- `read` 行选择/截断/多源；`glob` 窗口与零命中建议；`edit` hashline + `replace_all`。
- browser 等待条件、超时预算、域白名单、入参守卫、引擎互斥、只读剥离。
- computer 独立 worker、监督器、三层只读分档、剪贴板优先策略。
- 双能力审批门（逐次询问 + 规则引擎 + fail-closed）。

## 五、运行问题记录

1. 复现并修复了 `glm-5.3-flash` 被错误注入 `tool_stream` 导致的工具调用首包悬挂（已改 `providerCompatRegistry.ts` 并加 7 例测试）。
2. 报告核对过程中 IDE 线程出现长首包/压缩抖动；已中止并改用低 thinking + 受限工具 profile 继续。
3. 本报告为当前 worktree 的任务产物；报告外已落地 provider 兼容修复、write 读前置、grep 上下文、find 结果数、browser console/errors 五类改动及对应测试。
4. 命令摘要回显修复：`terminal.write` 的命令正文位于 `data` 字段，卡片与实时活动行此前只读 `label/command`，导致摘要为空；已补 `summarizeTerminalArgs` 并接入工具卡与活动行，新增定向测试。
5. 上下文回收补齐：新增 `checkpoint(goal)` 与检查点模式 `rewind(report)`；回退锚点由消息快照反查，报告落为分支摘要，旧 `targetMessageId` 模式保留。

## 六、第二轮落地（2026-11-04）

### 6.1 已落地

| 项 | 行为 | 证据 | 提交 |
|---|---|---|---|
| PUT 范围编辑 | `PUT N.=M:` 闭区间替换，支持空体删除、乱序/越界/体行前缀校验 | `hashlineCore.ts`、`editIntegration.ts`、`ideChatService.ts` | `b098ccae` |
| edit errorKind | 错误话术携带 `missing_tag/stale_tag/out_of_range/out_of_order/no_match` 等结构化标识 | `hashlineCore.ts`、`editIntegration.ts` | `b098ccae` |
| GLM-5.2/5.3 窗口 | 上下文窗口按 1M 解析，避免误触发轮内压缩 | `shared/ai/ideContextWindow.ts` | `a41a5645` |
| 轮内裁剪记账 | 裁剪返回真实 `toolCallId`，账本按标识定位条目，占位带幂等标记 | `chatContextCore.ts`、`sendPathWiring.ts`、`ideChatService.ts` | `a41a5645` |
| 条目一致性校验 | 结构化正文按账本同源文本投影比对，消除误报 | `entryConsistency.ts` | `a41a5645` |
| ZAI 思考语义 | 开启思考时发送 `thinking.enabled` + `reasoning_effort`；仅显式 off 才 disabled | `compat/providerStreamCompat.ts` | `413b0304`、`1eabc5db` |

### 6.2 运行问题与根因

1. **线程工作区根错误**：线程以主仓库为根，`read/glob/list_dir` 对 worktree 全部报 `outside the workspace`，内核改用 `bash` 绕过。修复：将窗口根切到 worktree；随后相对/绝对读取、grep 基准全部正常。
2. **GLM-5.3 被按 128k 解析**：系统前缀约 192KB，历史稍增即触发 mid-turn 压缩；压缩改写热前缀导致 provider 缓存从命中变 0，出现分钟级卡顿。已按 1M 解析。
3. **轮内裁剪记账错位**：`compactModelMessagesForStep` 只返回条数，调用方按“前 N 条消息”记账，与实际被裁的大工具结果不对应 → 每步重复裁剪、缓存反复失效。已改为按 `toolCallId` 精确记账。
4. **ZAI 思考默认开启**：模型档位 off 时运行时不发 thinking 字段，端点仍按默认思考直到 `max_tokens`（16k），单步可达 5 分钟。已按 ZAI 方言对齐：开启发 `thinking.enabled + reasoning_effort`，off 才发 disabled。
5. **原生 edit 误报（未修）**：新鲜完整 read 后立即 edit 仍报 `file changed since your last read`，但改动实际落盘；内核因此重复读取/重试并写下临时脚本。当前规避：`write` 整文件重写或 `bash + node -e` 机械替换。
6. **max_tokens 文本续写循环（未修）**：glm-5.3-flash 在分析阶段连续 `max_tokens 截断续写 kind=text`，重复输出同一段分析且不产出工具调用；本轮任务因此中止。

### 6.3 第二轮验证

- `pnpm exec jest`：hashlineCore、editIntegrationRange、providerCompatRegistry 共 31 项通过。
- `pnpm run typecheck:changed`：main 单元 0 错误。
- `pnpm exec eslint <改动文件>`：0 错误。
- `pnpm run rules:check`：通过。

### 6.4 剩余项

- read：JSON 读取 + `q` 过滤、二进制拒绝话术、行选择器边界（引擎与接线均未落）。
- grep：命中总量上限触发的 INCOMPLETE 尾注（已定位 `stats.truncated && !filesCapped` 缺口）。
- browser/computer：frames/aria、下载/上传、监督器、平台差异仍待第三批深度核对。
- 原生 edit 的读后写版本门禁与 max_tokens 续写循环需单独修复。
