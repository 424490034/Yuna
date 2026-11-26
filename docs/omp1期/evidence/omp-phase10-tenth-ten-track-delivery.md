# 第十期第十轮十路探索：交付组织定稿（任务分解总表、61 号骨架、决策收敛、风险登记簿、技术债清单）

> 上游：`D:\code\oh-my-pi` @ `0ba99d7b35`。本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。方式：10 路只读并行（交付组织专项）。
> 用途：第十期收口——支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md) 定稿与后续 61 号波次文档。

---

## 0. 十路任务与主结论

| 路 | 范围 | 主结论 |
|---|---|---|
| 1 | 联合任务分解总表 | W0 试前→W1 升级五 PR→W2 并行扩展（14 任务/worktree）→W3 根修回归；ideChatService 热文件段归属表 |
| 2 | 61 号骨架 | 12 个 worktree 布局（00-integration~11-regression）；与 59 号差异：新增 W0、冲突矩阵转移 |
| 3 | 决策收敛 | 6 项原决策全部收敛默认建议 + 新增 D7-D10 四项 |
| 4 | 风险登记簿 | 升级 6 + 回灌 5 + P0 4 = 15 条；Top5 看板必跟 |
| 5 | 技术债清单 | 暂不接入 4 + 范围外 6 + 降级/另立 7 = 17 条 |

---

## 1. 路 1：联合任务分解总表

**波次模型**（沿 59 号 worktree/门禁：主控集成分支、任务 worktree、定向 Jest+rules:check 单任务门禁、合并后全量门禁）。

### W0 试前（主控，串行，S）
| 任务 | 内容 | 验收 |
|---|---|---|
| P10-PRE | bun 1.4.2→1.4.5 下载+六平台 sha256；win32-arm64 natives 探测；备份 build/ide/dist+vendor 与 resources/ide 整目录；CHANGELOG 盲区差集核对；固定 BASE_SHA+基线门禁 | 备份哈希留痕；基线已知失败记录 |

### W1 升级先行（独立 worktree wt10-up，五 PR 串行 P1→P2→P4→P3→P5；P2/P4 同触 ideToolVendor.d.ts 不得并行）
| PR | 范围 | 验收 | 量级 |
|---|---|---|---|
| P1 | bun+二进制、poc 锁 19.2.1 | verify 全 pass、bun=1.4.5 | M |
| P2 | ensureTheme、ideToolVendor.d.ts、删 tryOld | lspCapability/Routing/protocol Jest | S |
| P4 | embedded-extension 换源+installRegistryFile | 实机 /ext probe、versionMismatch=false | M |
| P3 | staging 默认值+6 类 mock 校准 | 三条必跑 Jest+check:gates:phase6 | S |
| P5 | 文档与 tasks.md | 明暗主题实机 | S |

### W2 并行（与 W1 同时开工，四主路各占 worktree，互零文件交集）
| 任务 | worktree | 所有权 | 依赖 | 验收 | 量级 |
|---|---|---|---|---|---|
| P9-01（含 P9-02/03、补丁 B→A→接线→C→D） | wt10-mcp | mcp/host/*、mcp/dataPlane 新三文件、McpClientRuntime/McpService | P10-03（D 组） | 真实 stdio+remote 各一条主会话 discover/call；两会话共享上游；daemon 断连回退 | L |
| P9-04 Skills 单管线（含四增补） | wt10-skill | aiRuntime/prompt/skill*、skillCapabilitySources、快照服务 | 无 | 同名跨来源/禁用不占键/skill:// containment | L |
| P9-05 Workspace 单次索引（含五增补） | wt10-ws | workspaceContextCore、bundleCore 新建、contextFiles、agentMessagePrepCore | 无（index 仅消费） | 多层 monorepo 祖先顺序；遍历次数下降 | L |
| P9-13① 冻结+封顶；②加固 | wt10-vcs | vcs/selective*、selectiveBlobCore 新建 | 无 | 七类夹具；8MiB 内存封顶 | M+S |
| P10-02 OAuth refresh | wt10-oauth | providerTokenRefreshCore/Service/OAuthDiscovery/compatRegistry | 无 | login→refresh→拒绝→恢复真实链路+单测 | M |
| P10-03 MCP step-up | wt10-oauth | mcp/oauth/provider、McpClientRuntime 403 段 | 无；先于 P9-01-D | 403 授权成/败夹具；safeStorage 拒绝明文 | M |
| P9-19 四件（①exclusive ②阶梯 ③有界 reap ④事件推送=P10-11 主项） | wt10-wait | toolConcurrencyScheduler、waitKernelLadder、asyncJobManagerCore、chatRpc、useAsyncJobs | 无 | [TaskCreate,wait] 顺序 6 用例；jobs_changed 合帧 | S+S+S+M |
| P10-08 渲染三件套 | wt10-render | ChatMarkdown、markdownBlockCache 新建、LiveAssistantTail、WidgetStreamingBlock | 无 | 每 delta 重解析降 ≥90% | M |
| P10-11 其余轮询事件化（18 处） | wt10-poll | 各 hook/JobManager 事件桥 | ④先落 | 500ms 合帧+降频兜底 | M |
| 透传 details（第七轮 P0） | wt10-proxy | ideToolProxies、ideNativeTools | 无 | read 截断/grep 触顶尾注 Jest | S |
| 压缩兜底四项 | wt10-compact | compactionMethodOrderCore、modelCompactionThresholdCore、ideContextWindow | 无 | 反转断言用例全过 | M |
| bash 收割+审批 P0 排查+提示词吸收 | wt10-tool | ideNativeTools bash 段、leftover 收割、审批重试路径、systemPromptAssembly | 无 | `&` 族收割 Jest；refused 不重放确认 | M+S+S |
| xd:// 清理 | wt10-up（并入 P2 后） | xdevDispatch、agentChatSegments、审批卡文案 | W1 | xd:// resolve/reject、文案无设备调用 | S |
| P10-12 chat 延迟 import（main.ts 导入图 L 另立一期） | wt10-ws 后批 | ideChatService:35-262 | P9-05 合并后 | 启动 import 图缩减 | M |

### W3 根修与回归（硬依赖 W1，串行）
| 任务 | 内容 | 量级 |
|---|---|---|
| P9-13③ | commitReconciled 单调用替换+**整体删除** TS 对账（禁双轨） | M |
| P10-07/P10-16 | LSP inotify 自适应/daemon lease/cwd 占用对齐 | M |
| 升级回归 | verify→bundle→6 层清单→13 步冒烟→回滚演练→四关灰度 | L |

### ideChatService 热文件段归属（同文件多任务，合并时主控串行 rebase）
L35-262 import 段→P10-12；L4141-4202 压缩段→压缩兜底；L5184/6000-6700 技能段→P9-04；MCP 调用面→P9-01；L9033+ bash 段→bash 收割；L10035/L10102 wait 调用点→P9-19①；prep/消费点 22578/17884→P9-05；重试路径→审批 P0。冲突处理：按段归属合并，跨段改动先报主控。

**合并顺序**：W0→W1（P1-P5）→W2 四主路→W2 后半批（依赖序：P10-03→P9-01D；P9-19④→P10-11；P9-05→P10-12）→W3。

---

## 2. 路 2：61 号波次文档骨架

**结构**（沿用 59 号门禁模型）：§1 统筹模型（主控集成分支 `dev/phase10-omp`，新增波次制 W0→W3，升级波先行）；§2 基线与环境（2.1 启动检查/BASE_SHA/基线门禁五项；2.2 新增 W0 试前 11 项 pre-flight；2.3 worktree 布局表）；§3 波次任务卡（五栏格式：目标/Owned files/禁止改/验收/测试/风险，内容 TODO 指向第十期证据）；§4 合并顺序与门禁（W1 追加 verify:worker-staging）；§5-§7 沿用 59 号。

**12 个 worktree**：

| 目录 | 分支 | 波次 | 所有权 |
|---|---|---|---|
| 00-integration | dev/phase10-omp | — | 集成 |
| 01-upgrade | p10/01-upgrade | W1 | build/ide*、scripts/bundle、engine-version、bun.exe；五 PR 串行 |
| 02-mcp | p10/02-mcp | W2 | mcp host 层四组补丁 B→A→C→D |
| 03-skills | p10/03-skills | W2 | P9-04 Skills |
| 04-workspace | p10/04-workspace | W2 | P9-05 Workspace |
| 05-vcs-freeze | p10/05-vcs-freeze | W2 | VCS 冻结①②级 |
| 06-oauth | p10/06-oauth | W2 | mcp/oauth/provider.ts、refresh 协议 |
| 07-perf | p10/07-perf | W2 | P10-08/11/12 落点 18 处 |
| 08-tools-xd | p10/08-tools-xd | W2 | P10-13 工具面+xd 清理+P10-15 ensureTheme |
| 09-rpc-lsp-provider | p10/09-rpc-lsp-provider | W2 | P10-04/07/10 协议增量 |
| 10-vcs-rootfix | p10/10-vcs-rootfix | W3 | P9-13③（唯一硬依赖 W1，独立审查） |
| 11-regression | p10/11-regression | W3 | 6 层回归清单 A-F+13 步冒烟+回滚演练 |

**与 59 号差异**：新增 W0 试前层；结构由"10 任务平行"改为 W1 先行→W2 四路+扩展并行→W3 硬依赖升级；冲突矩阵转移——热文件从 ideChatService/AppMainWorkspace 转为 ideToolVendor.d.ts（升级波内 P2/P4 强制串行）、worker-staging-core.ts、build/ide-tool-poc/package.json、mcp/oauth/provider.ts；05-vcs-freeze 与 10-vcs-rootfix 同域须先后串行；W2 与 W1 文件所有权零交集。

---

## 3. 路 3：最终决策清单（供 Sir 批量拍板）

| 决策 | 选项 | 默认建议 | 依据 |
|---|---|---|---|
| D1 升级路径 | A npm 19.2.1 / B 源码构建 / C 续 18.20.2 | **A，升级先行作 P0 首项** | P10-01 复评+升级无阻断+W1 排期 |
| D2 P9-13 基线 | 一次到位 / 拆两级 / 不采纳 | **采纳两修复并拆两级**（L1 封顶+加固先做；L2 commitReconciled 随升级） | 第二轮执行分级 |
| D3 MCP 补丁方式 | cherry-pick 四组 / 等升级整体对齐 | **cherry-pick 并入 P9-01~03，顺序 B→A→C→D** | 第二轮落点全映射 |
| D4 性能回灌排期 | 全入十期 / 部分入 / 留 58 号 | **部分入**：帧缓存+指纹短路、Job 事件/knowledge、chat service 延迟 import 入十期；main.ts 导入图单独一期；P9-19 四件随 W2/W3 | 第二轮落点分级+第七轮确认+第六轮基线方案 |
| D5 OAuth 排期 | 随升级同批 / 独立批次 | **随升级同批（W2）**，实机验证放 staging 窗口 | 第二轮规格就绪，仅缺真机 |
| D6 LSP 跟进 | 升级后对齐 / 提前改 | **升级后对齐**；MAX_TREE_DIRS 废弃改上游 inotify 四件套 | 第二轮设置零缺口+自适应实为 19.1.1 |
| D7 bun 1.4.5 窗口 | 随 W1 / 提前 / 缓 | **随 W1 同批**（唯一环境阻断，一处常量） | 第四轮 |
| D8 win32-arm64 缺版 | 等补发 / 暂用 19.2.0 / 跳过 | **暂用 19.2.0**（本机 win-x64 不受影响） | 第四/八轮 |
| D9 升级先行 vs P0 并行 | — | 确认**升级先行**；P9-01/04/05 与版本无关可并行 W2 | 第八轮 |
| D10 xd:// 处置深度 | 重写 tool commands / 仅必改+清理 | **仅必改+清理**（拦截改 resolve/reject、卡片兼容、C 类改名；自有协议栈保留，完整重写列后续可选） | 第六轮路 7（自有实现，升级不强制重写） |

---

## 4. 路 4：风险登记簿（15 条）

### 升级风险
- **U1**｜Bun 版本阻断：1.4.2 < floor 1.4.4｜**高**（既成事实）｜verify/bundle 全链不可跑｜提 1.4.5 重下+SHA+.bun-version｜升级暂停 poc 改回+备份 dist 回滚
- **U2**｜natives 错配：pi-natives 与 JS 版本/vendor 残留不一致｜中｜worker fail-loud｜删 node_modules 重装+verify natives+probe，probe 失败禁打包｜备份 dist 整目录回滚
- **U3**｜win32-arm64 natives 缺 19.2.1｜中（仅跨平台打包）｜win-arm64 包构建失败｜暂用 19.2.0 或等补发｜win-arm64 缓发
- **U4**｜CHANGELOG 盲区：约 40% fix 无主日志记录（含被重写删除的 RPC 事件契约）｜**高**｜隐蔽回归漏测｜git log -S 差集+定向补冒烟｜灰度四门禁任一 fail 即回滚
- **U5**｜行为变化三高危（xd:// 消失/中断后台化/rewind 开新 session）｜**中高**｜审批卡失效/感知混乱/session 锚定断裂｜六轮路 7 三类适配+三面回归｜magic 版本门禁回退；单项修复或 poc 改回
- **U6**｜exports 通配解析未实测（目录式子路径）｜低中｜运行时模块解析失败｜staging 安装后 import 冒烟｜exports 手工映射

### 回灌风险
- **B1**｜ideChatService 热文件段归属冲突｜中｜并行互相覆盖｜按 W2 所有权划定+单 owner 串行接线｜该文件 wave 串行化
- **B2**｜压缩语义反转（空序返回 [] 禁压缩，5 组测试反转）｜中｜旧配置意外禁压缩→上下文溢出｜按九轮路 5 清单同步反转测试+补 skipReason｜回退显式链不补 soft
- **B3**｜队列事件风暴（jobs_changed 高频打爆 IPC）｜低中｜渲染卡顿｜仅状态迁移触发+500ms 合帧+兜底降频 30s｜回退纯轮询
- **B4**｜块缓存内存（WeakMap/Map 失控）｜低｜长会话内存上涨｜键含 theme 自动失效+LRU(500)+采样验证｜关闭缓存整段直出
- **B5**｜xd:// 清理遗漏（六文件/五件套/卡片/catalog/e2e 残留死引用）｜中｜失效入口残留｜三类清单逐项核销+catalog 重新生成｜help:// 路由兜底

### P0 风险
- **P-r1**｜P9-01 双栈过渡期（era 键带凭据/detectMcpDaemon 恒空）｜中｜决议漂移/租约不共享/凭据泄漏日志｜auto 规则+serverId 降级缓存+public identity｜单 server 或全局回退 legacy
- **P-r2**｜P9-04 快照失效风暴（rediscovery→invalidate 频繁）｜中｜回合内重复全量扫描｜TTL+失效键绑 generation+单点接线｜退回 loadWorkspaceDiskSkills 直读
- **P-r3**｜P9-13 冻结 hash-object 性能（逐文件 -w）｜中｜大/多文件草稿卡顿｜cat-file -s 前置封顶｜不冻结维持现状
- **P-r4**｜OAuth 真实凭据未实测（refresh 重写/step-up 仅夹具）｜**中高**｜真实 provider 失败/误禁凭证｜Jest 失败路径+真实链路各一条+P10-02 先落｜瞬时沿用旧 token+5min backoff；dead-grant 提示重登

**Top5 看板必跟**：U1（bun 阻断）→ U5（三高危）→ U4（盲区漏测源）→ B1（热文件冲突）→ P-r4（OAuth 唯一无真实环境验证面）。

---

## 5. 路 5：技术债登记清单（17 条）

### 暂不接入项（4）
| 债项 | 触发条件 | 归属期 |
|---|---|---|
| pi-native roster（GET /v1/pi/models） | gateway 接入 omp auth gateway 体系 | 升级后评估 |
| openrouter discovery.type | 引入 omp models.yml 配置面 | 随 P10-10 复评 |
| Devin fast lane | 接入 Devin provider | 接入即做 |
| 新 provider 显式接入（枚举/registry/icons/glm-5.4 兜底 4 处） | 用户需设置页建账户 | P10-10 或下一期 |

### 范围外项（6）
| 债项 | 触发条件 | 归属期 |
|---|---|---|
| pi-tui 重建（3148 文件） | Electron 渲染层直接消费 pi-tui | 永久登记 |
| xd://→tool commands 上游形态完整重写 | 升级后自有实现不满足时（D10 默认仅清理） | 后续可选 |
| 二进制分析面（tiny/disasm/ghidra/ida/binja/mnemopi） | 二进制分析产品需求 | 无限期 |
| tray/live | 复刻上游 TUI tray UI | 随 UI 复刻任务 |
| 跨实例 messaging / ovnfs session 归属 / fork Tern tab | daemon 多实例场景落地 | 下一期评估 |
| archive native/budgeted transcript 复刻 | 自有 archive 不满足检索 | 无限期 |

### 降级/另立任务项（7）
| 债项 | 触发条件 | 归属期 |
|---|---|---|
| mediaPath/displayTargets 只透传不接线 | 需要展示媒体/多视图产物 | P1 |
| grep nextSkip 仅文本由 fileLimitReached 推导 | 随升级补字段或翻页体验投诉 | 升级批次 |
| isTruncatedReadProjection 文本判定 | P1 切 details.truncation | P1 |
| widget spec/输出流 | 任务卡片实时进度通道需求 | 另立任务 |
| magic 12 轮 loop（=P9-09，细节已齐备未排期） | edit 引擎对齐批次启动 | P9-09 排期 |
| D 组 step-up 状态机未接 host | P9-01 统一接 host 时移植 tool-bridge | 随 P9-01 |
| LSP idleTimeoutMs 暴露 | 用户需面板调节空闲回收 | 另立配置项任务 |
