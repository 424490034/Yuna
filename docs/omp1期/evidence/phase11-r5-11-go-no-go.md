# R5-11：第十一期实现前 Go/No-Go、风险登记与文档一致性审计

> 角色：第十一轮 OMP 同步（R5）探索代理 R5-11。
> 上游：`D:\code\oh-my-pi`（分析 HEAD `2c974c4c`，2019.4.1 tag 面；交付目标 `19.4.0`）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 `19.2.1`）。
> 性质：**只读审计 + 只写本文件**；未改 66/67/README，未改业务代码，未提交，未动上游。
> 依据：`66-第十一期OMP同步清单.md`、`67-第十一期并行搬运计划.md`、`README.md` §12，以及 `evidence/phase11-r3-*`、`phase11-r4-*` 的结论段。

---

## 1. 结论摘要（含 Go/No-Go 判定）

**总判定：Go（有条件启动 W0）；全量搬运为「分阶段 Go」，其中 P0-02 / P0-11 / retainedPrompts / R5 web reader 为「No-Go（等发版）」。**

理由（均为已确认事实，非推断）：

1. W0 目标 `19.4.0` 已在临时目录真跑成功：`bun install` 9.93s / 61 包 / exit 0，`dump-tools` 2.3s / exit 0，catalog 14 项（R4-01 §8）；六平台 leaf 齐全且自洽（R3-07 §7）。
2. W0 验收口径已落地：bash 无 `cwd`、含 `notify`、timeout 为参数级 `clamped to 1-3600`，`failed=2`（hub/github）为预期（R4-01 §7~§8；67:57）。
3. Rust R1-R4 原型对拍全一致，`createRequire(.node)` 兜底有效，19.2.1 addon 足够（R4-02 §9；R3-10 §8）。
4. 但 `19.4.1` 未发布（E404），`pi-natives@19.4.1` 的 darwin leaf 缺失（R3-07 §8；R4-09 §6）：**凡依赖 19.4.1 的项当前不可做**。
5. `job slug`（`1122fba3af`）与 `retainedPrompts` 均不在 19.4.0/19.4.1 发布面（R3-07 §7；66:117）；单 addon 仅 19.4.1（R3-07 §7）。

结论细化：

| 范围 | 判定 | 条件 |
|---|---|---|
| W0（worker 19.4.0 + catalog + arm64 fail-loud + staging 安全） | **Go（有条件）** | Sir 明确启动指令 + 本文 §4 文档修正 + §5 的 W0 前清单全绿 |
| W1（P0 正确性 + P1 能力） | **Go（按 PR 拆分后）** | 依赖 W0 落地与各轨失败用例先红 |
| P0-02 单 addon / P0-11 slug / retainedPrompts / R5 web reader | **No-Go（延后）** | 等 19.4.1 引擎发版且 darwin leaf 补齐 |
| 发版 | **No-Go（当前）** | 更新链签名、SBOM、公证等 R4-07 门禁未就绪 |

> 说明：66:113、67:6 仍写「本轮不执行搬运」，因此**当前真实状态是「分析完成 + 待启动指令」，不是「已批准开工」**。本文给出的 Go 是技术可行性判定，不等于绕过 Sir 的启动授权。

---

## 2. 风险登记表

口径：P0=协议/正确性/安全/交付破坏；P1=高价值能力/性能/关键回归；P2=次要/可灰度；P3=记录/延后。负责人槽位对应 67 §2 的轨道目录，`integration` 指 `00-integration`。

| ID | 类别 | 严重度 | 触发条件 | 影响 | 缓解 | 负责人槽位 | 状态 |
|---|---|---|---|---|---|---|---|
| R-01 | 版本/交付 | P0 | 任一步骤写死 `19.4.1` | `bun install` E404、矩阵失败（R3-07 §8-1） | 锁定 `19.4.0`；`npm view ...@19.4.0 version` 必须 E200 | `09-peripheral` + `10-delivery` | 开放 |
| R-02 | 跨平台 | P0 | 升级 `19.4.1` 前未核 darwin leaf | macOS 缺包、六平台矩阵 fail（R3-07 §8-2；R4-09 §6-2） | 升版前逐平台 `npm view`；未齐不升 | `09-peripheral` + `10-delivery` | 开放 |
| R-03 | 原生加载 | P0 | 19.2.0 arm64 leaf 与 19.4 loader 混装 | `dlopen` 版本戳硬失败（R4-09 §6-1） | 删除 `19.2.0` 回退，改「同版要求 + fail-loud」 | `09-peripheral` | 待 W0 落地 |
| R-04 | 安全/发布 | P0 | 未签名更新包上线 | 更新链可被篡改投递（R4-07 §9-1） | `publisherName` + 签名骨架 + `signtool verify` 门禁 | `10-delivery` | 开放（存量） |
| R-05 | 供应链 | P0 | staging 裸 `bun install`、无 frozen lock | 构建机执行任意 postinstall、产物不可复现（R4-07 §9-2） | `--ignore-scripts` + lockfile 冻结 + 白名单 | `10-delivery` | 待 W0 落地 |
| R-06 | 计划偏差 | P1 | 把「job id 变 slug」当作 W0 收益 | P0-11 排期落空（R3-07 §7；66:26 vs 66:36） | 从 P0-01 剥离；保持 `bg_` 兼容 | `02-tools` | 已在 66:117 纠偏，原文待修 |
| R-07 | 版本/原生 | P1 | 提前采用单 x64 addon | 仅 19.4.1 有，19.4.0 仍是双变体（R3-07 §7） | 本轮保留双变体，P0-02 延后 | `09-peripheral` | 已延后 |
| R-08 | 压缩/数据 | P1 | 依赖上游 `retainedPrompts` | 19.4.0/19.4.1 均无该字段（R3-07 §7；R3-02 §6.3） | 转下游自研可选；需先补 `attribution` 来源位 | `01-agent-core` + `07-agent-memory` | 已延后 |
| R-09 | 交付/安全 | P1 | SBOM 不含 worker/native | 漏洞/许可证应急漏项（R3-09 §8-1；R4-07 §9-3） | `generate-sbom.mjs` 纳入 `pi-coding-agent`/`pi-natives`/`puppeteer-core` | `10-delivery` | 开放 |
| R-10 | 合并冲突 | P1 | 多轨同时改 `ideChatService.ts` | 42 个测试引用；冲突致后续全体重基（R3-06 §7-1；R4-05 §7-1） | 严格 PR-05→PR-07→PR-08 串行 | `integration` | 开放 |
| R-11 | 错误分类 | P1 | 01/04/05/08 各自改写 `llmErrorClassifyCore` | 签名拒绝/overflow/限流/传输耗尽语义互相覆盖（R3-06 §7-2） | PR-02 先冻结统一 `kind` 枚举 | `integration` + `01/04/05/08` | 开放 |
| R-12 | MCP 传输 | P1 | 未补直接用例即改 `remoteHttp.ts`/`peers.ts` | 415/422、SSE 保活回归无网（R3-06 §7-6；R3-03 §8） | 先补 host 直接单测，再改传输 | `03-ext-mcp` | 开放 |
| R-13 | OAuth 安全 | P1 | 照搬而非重写 | 下游为未接线纯函数，恒定时间 state/超时/登出语义缺失（R3-04 §7-2；R4-06 §8-7） | 新建 callbackServer + `secureCompare`，安全用例先红 | `04-provider` | 开放 |
| R-14 | 性能 | P1 | 渲染路径同步调 native | 大文本阻塞主进程（R3-08 §11-2；R4-08 §8） | 小文本阈值走 JS、折叠在主进程/worker、保留开关 | `11-rust` + `05-ai` | 开放 |
| R-15 | 版本偏斜 | P1 | 直接调用缺失导出 | 19.2.1 缺 6 编码与 `analyzeBashApproval`，`undefined is not a function`（R3-08 §11-1；R4-02 §8-2） | 运行时能力探测 + fail-loud + JS 回退 | `11-rust` + `09-peripheral` | 开放 |
| R-16 | 加载器 | P1 | 依赖 `import.meta.dir` | Node v24 为 `undefined`，ESM 直载失败（R4-02 §8-1） | `createRequire(.node)` 兜底；Electron 主进程实测 | `11-rust` | 部分验证（win 原型通过） |
| R-17 | 压缩 | P1 | 阈值预览与计算分叉 | 「显示 690K、实际 850K」（R3-06 §7-3） | PR-07 单一实现，PR-06 预览只读；按下游公式断言 | `07-agent-memory` | 开放 |
| R-18 | 计量口径 | P1 | 聚合层出现 `?? 0` | 未知 aiu 被显示为 0 credits（R3-04 §7-4） | ingest/rollup/前端三层统一 `NULL≠0` 断言 | `08-infra` | 开放 |
| R-19 | 恢复语义 | P1 | 以 `result===''` 近似「已启动」 | 误判未执行调用为已执行导致不重放（R3-01 §7-2） | 通知文案写「可能已执行」，不得称「仍在运行」 | `01-agent-core` | 已定策略 |
| R-20 | 工具循环 | P1 | AI SDK 对未知工具直接 `NoSuchToolError` | unresolved 连击无法形成（R3-01 §7-7） | 先写事件形态探针用例，再定阈值 | `01-agent-core` | 待探针 |
| R-21 | 调试隔离 | P1 | 主仓直接启动长时 dev 实例且并行改 `src/main/**` | 主进程重建重启所有窗口（AGENTS worktree 规则；R3-05 §5-3） | 用独立 worktree 跑实机；`--runTestsByPath` 防重复计数 | `integration` | 开放 |
| R-22 | CI/跨平台 | P1 | 仅 win32-x64 验证就发布 | arm64/mac/linux 真实加载未覆盖（R4-09 §6-3~6；§7.3） | 六平台 runner + 真机确认清单 | `10-delivery` | 开放 |
| R-23 | 测试设施 | P1 | 未建假 MCP/OAuth/sqlite/tokenizer 设施 | 相关用例无法先红后绿（R4-03 §5） | W1 前先建设施（`node:http`、真实 better-sqlite3、`@jest-environment node`） | `integration` | 待建设 |
| R-24 | Rust 语义 | P2 | 裸替换 grep/glob | hidden/排序/大文件窗口/方言差异（R4-02 §8-3~8-5；R3-08 §11-4） | 适配层显式对齐 + 金样对拍 + 开关回退 | `11-rust` | 开放 |
| R-25 | 数据迁移 | P2 | 只加 schema 不接写入端 | 「字段在、功能不在」（R3-09 §8-4） | 端到端用例兜底，可选字段不升版本 | `07/08` | 开放 |
| R-26 | 测试基线 | P2 | 忽略既有失败 | `secretsRestoreWiring` 1 红与新增回归混淆（R3-05 §4.1） | 合并前明确「修测试或修源码」，并记录放行 | `integration` | 已登记 |
| R-27 | 文档一致性 | P2 | 按 66/67/README 旧表述执行 | 版本/工作区数量/严重度口径误导（见 §4） | 落地前修正 §4 全部条目 | `00-integration` | 开放 |
| R-28 | 性能/成本 | P2 | `summaryMaxTokens` 默认放宽 | 摘要成本上涨（R3-02 §7-7；R4-06 §8-6） | 未配置保持 4000；灰度看 p95/单会话成本 | `04-provider` + `07` | 待产品确认 |
| R-29 | 计划范围 | P3 | 提前排 R5 web reader | 依赖 19.4.1 `renderHtml/Reader`（R3-11 §6.2） | 明确延后，不纳入本轮 | `11-rust` | 已延后 |

**计数：P0=5，P1=18，P2=5，P3=1，合计 29。**

---

## 3. 决策日志

| ID | 决策项 | 结论 | 状态 | 依据 |
|---|---|---|---|---|
| D1 | worker 升级落点 | `19.2.1 → 19.4.0`，并行工作区独立分支 | 已定 | 66:108；R3-07 §7 |
| D2 | Rust 范围 | R1 diff + R2 tokenizer + R3 grep + R4 glob；19.2.1 addon 足够 | 已定 | 66:109；R4-02 §9 |
| D3 | 搬运范围 | P0 全部 + P1 全部；P2 只登记 | 已定 | 66:110 |
| D4 | 工作区 | `D:\code\me\yuan-platform-wt11`；分支 `dev/p14-sync`；**实际 12 个 worktree（00 集成 + 01..11）** | 已定（数量需修正） | 66:111；67:17/34-45 |
| D5 | 19.4.1 可用性 | 未发布、不得使用；分析 HEAD 仅作参照 | 已定（事实约束） | R3-07 §8-1；66:115 |
| D6 | P0-02 单 x64 addon | 延后；本轮保留双变体 | 已定 | R3-07 §7；66:27 |
| D7 | P0-11 job slug | 延后；保持 `bg_` 兼容，可加宽进解析预留 | 已定 | R3-07 §7；67:88 |
| D8 | retainedPrompts | 上游未发版 → 下游自研可选；需先补 `attribution` 来源位 | 已定（可选） | 66:117；R3-02 §6.1 |
| D9 | arm64 回退 | 删除 `19.2.0` 回退，改「同版 + fail-loud」 | 已定（W0 采纳） | R4-09 §6-1；67:58 |
| D10 | 更新链签名 | 需 Ed25519 + Windows Authenticode 门禁，密钥/证书另立 | **待定**（材料未就绪） | R4-07 §7/§9 |
| D11 | P0-03 重放语义 | 保守 `replayTools:false`；通知用「可能已执行」 | 已定 | R3-01 §7-2/§7-8 |
| D12 | 默认 `summaryMaxTokens` | 未配置时保持下游 4000，不照搬上游放大 | **待定**（需产品确认） | R3-02 §7-7 |
| D13 | edit 多匹配语义 | 原生「多匹配报错」vs 下游「替换首个」，需产品拍板或分支保留 TS | **待定** | R4-11 §8-1 |
| D14 | MCP/ACP 表单队列 | 必须合并为同一主进程队列，需获准改 ACP 侧 | **待定** | R3-03 §7.1/§8-4 |
| D15 | 插件 digest 方案 | 采用 staging 安装 + digest 排除 `node_modules`（方案 A） | **待定**（需 Sir 确认） | R3-03 §8-7 |
| D16 | R5 web reader | 等 19.4.1 的 `renderHtml/Reader`，本轮不做 | 已定 | R3-11 §6.2 |
| D17 | R6/R7 edit·AST | 19.2.1 即可先行，建议与 W0 同批以统一版本 | 已定（可先行） | R4-11 §7-4 |
| D18 | 合并顺序/PR 数 | `W0→08→01-core→05→06-core→01-wiring→04→07→03→02→09→10→11`，13 个 PR | 已定 | R3-06 §8；67:157 |
| D19 | 灰度开关 | 16 行为开关 + 4 数值设置，默认全关，env 可 kill | 已定 | R4-06 §2/§7 |
| D20 | mac 公证 | 纳入门禁但当前无 Apple 账号，登记为存量风险 | **待定/延后** | R4-07 §8；R4-09 §6-4 |
| D21 | 文档口径修正 | 版本目标、worktree 数量、severity 口径按 §4 修正 | **待定**（本文建议） | 本文 §4 |

---

## 4. 文档一致性审计

> 仅审计，不改 66/67/README。以下均为逐行核对结果；「建议修正」供 `00-integration` 在 W0 前统一落笔。

| ID | 文件:行号 | 现状 | 问题 | 建议修正 | 严重度 |
|---|---|---|---|---|---|
| C-01 | `66`:1、`66`:3 | 标题与 HEAD 写「19.2.1 → 19.4.1」「19.4.1」 | 与交付目标 `19.4.0` 冲突（66:115、67:53、R3-07） | 标题改为「19.2.1 → 19.4.0（分析 HEAD 19.4.1）」 | P1 |
| C-02 | `67`:4 | 「上游 …（19.4.1）」 | 易被当作 W0 落点 | 注明「分析基线 19.4.1，交付目标 19.4.0」 | P1 |
| C-03 | `README`:383 | 小节标题「…19.2.1 → 19.4.1」 | 同上 | 改为「→ 19.4.0（分析 HEAD 19.4.1）」 | P1 |
| C-04 | `66`:14 | §1 称 native「收敛为单一 x86-64-v2 addon，是最强破坏性变更」 | 单 addon 仅 19.4.1 且 P0-02 已延后（66:27、66:117） | 加注「（属 19.4.1，尚未采用）」 | P1 |
| C-05 | `66`:26 | P0-01「升级后 … job id 变 slug」 | 与 66:36、66:117、R3-07 直接矛盾（19.4.0/19.4.1 均无 slug） | 删除「job id 变 slug」，改「slug 属 P0-11，延后」 | P0（会误导排期） |
| C-06 | `66`:34 | P0-09「200k 字符硬截断 + 固定 4000」 | 与 66:31「下游摘要输入实为 60K 字符（非 200K）」矛盾 | 改为「60K 字符硬截断 + 固定 4000」 | P1 |
| C-07 | `66`:111、`67`:17、`README`:402 | 均写「11 worktree（00 集成 + 01..10 + 11-rust）」 | 00 + 01..10（10 个）+ 11 = **12** 个；67:34-45 表格实列 12 行 | 统一改为「12 worktree（00 集成 + 01..11）」；「11 路」指轨道数 | P1 |
| C-08 | `66`:104/121/157/193/257 | 章节顺序为 §6 → §8 → §9 → §10 → §7 | 编号与位置错序，§7 证据索引落到文末 | 将 §7 移到 §8 前，或 §8~§10 重编号 | P2 |
| C-09 | `66`:8 | 口径只定义 P0/P1/P2/N/A | 缺 P3，无法与 R5 的 P0-P3 风险表对齐 | 补「P3=记录/延后」 | P2 |
| C-10 | `README`:404 vs `67`:176 | README 引 R3「diff 3.2–10x、token 1.5–3.4x」；67 写「diff 3.2–12x、token 长文本 1.5–2.4x」 | 同一指标两处数值漂移（R4-02 复测为 3.2–12x） | 标注「R3 初测 / R4 复测」并给出最终值，避免双口径 | P2 |
| C-11 | `README`:401 | 「native 收敛为单 x64 addon；升级为首要前置」 | 暗示本轮即采用单 addon，与 P0-02 延后矛盾 | 补「单 addon 属 19.4.1，本轮保留双变体」 | P1 |
| C-12 | `66`:14 vs `66`:18/`66`:75 | 声明 `rust-version 1.101`，同时称本机 stable `1.100.1` 已就绪 | stable 版本低于声明值，表述易误解（实际靠 nightly 1.102 兜底） | 注明「stable 1.100.1 仅够 R1-R4；edition2024/1.101 项需 nightly」 | P3 |

**一致性问题数：12（其中 P0×1、P1×5、P2×5、P3×1）。**

---

## 5. 分阶段 Go/No-Go 清单

### 5.1 W0 前门禁（G-W0-*）

- [ ] **G-W0-01 启动授权**：Sir 明确下达启动指令（当前 66:113、67:6 仍为「不实施」）。
- [ ] **G-W0-02 版本核验**：`npm view @oh-my-pi/pi-coding-agent@19.4.0 version` = E200；`@19.4.1` = E404；`pi-natives@19.4.0` 六平台 leaf 存在（R3-07 §7）。
- [ ] **G-W0-03 工作区**：按 D4 建 **12 个** worktree，分支 `dev/p14-sync`；确认无并行会话改主仓 `src/main/**`（AGENTS worktree 规则）。
- [ ] **G-W0-04 备份**：`build/ide/vendor` + `bun.lock` + `ide-tool-catalog.json` 快照留存，可原子回滚（R4-10 §2.2）。
- [ ] **G-W0-05 基线**：目标分支重跑 Jest，锚定 157 套件 / 1584 用例 / 1 既有失败 / 5 skip（R3-05）。
- [ ] **G-W0-06 文档修正**：§4 的 C-01/C-05/C-06/C-07/C-11 至少五项已修（否则按错版本执行）。
- [ ] **G-W0-07 安全**：staging 安装命令含 `--ignore-scripts` 与 lockfile 冻结方案（R4-07 §7-1/7-2）。
- [ ] **G-W0-08 arm64**：删除 `19.2.0` 回退，改为同版 fail-loud（R4-09）。
- [ ] **G-W0-09 回滚预演**：`rollback-drill --backup <pre-w0> --component w0` dry-run 全绿（R4-10 §6.1）。

### 5.2 每轨 PR 前门禁（G-PR-*）

- [ ] **G-PR-01 文件认领**：本轨只改 owned files，共享热点先按 R3-06/R4-05 §5 认领。
- [ ] **G-PR-02 失败用例先红**：按 R4-03 §6 顺序，纯函数核心先写失败用例。
- [ ] **G-PR-03 开关默认关**：新行为必须挂 R4-06 对应开关，默认关闭，env 可 kill。
- [ ] **G-PR-04 类型前置**：需扩接口的（`IdeToolCallLoopGuard`、`IdeChatHistoryItem.attribution`、`CompactionContextEntry.retainedPrompts`）先改类型再测。
- [ ] **G-PR-05 范围检查**：改动文件 `pnpm run typecheck` / `pnpm run lint -- <files>` 通过；无 `any`、无内联样式、无硬编码颜色。
- [ ] **G-PR-06 专项设施**：MCP 轨先补 host 直接单测；OAuth 轨先建 `127.0.0.1` 回调服务器与安全用例；SQLite 轨用真实临时库。
- [ ] **G-PR-07 UI 验收**：涉及设置/消息渲染的，明暗双主题实机核对，无空白/重复卡片/字间距粘连（AGENTS 强制）。

### 5.3 合并前门禁（G-MERGE-*）

- [ ] **G-MERGE-01 顺序**：遵守 `W0→08→01-core→05→06-core→01-wiring→04→07→03→02→09→10→11`（67:157；R3-06 §8）。
- [ ] **G-MERGE-02 全量类型**：`pnpm run typecheck`。
- [ ] **G-MERGE-03 回归锚点**：受影响 Jest 对照基线，不得新增失败；`secretsRestoreWiring` 按既定策略处理并记录。
- [ ] **G-MERGE-04 静态门禁**：`pnpm run lint -- <files>`、`pnpm run rules:check`、`git diff --check`。
- [ ] **G-MERGE-05 文档/接线**：`pnpm run docs:lint`、`pnpm run check:wiring`、`pnpm run build`。
- [ ] **G-MERGE-06 W0/11 专项**：`node scripts/natives-matrix.mjs --check --json` = `ok=true`；13 步冒烟 pass；`pi_natives` 真实加载/导出探测。
- [ ] **G-MERGE-07 回滚可用**：对应 PR 可独立 revert；开关可一键关闭（R4-10 §6.3）。
- [ ] **G-MERGE-08 冲突冻结**：`ideChatService`/`llmErrorClassifyCore`/`defaultSettingsCatalogCore` 未出现跨 PR 同写（R4-05 §5）。

### 5.4 发版前门禁（G-REL-*）

- [ ] **G-REL-01 安全 16 项**：R4-07 §7 checklist 全绿（锁冻结、`--ignore-scripts`、审计、许可证、SBOM、矩阵、vendored sha256、签名、公证、更新签名、清单签名、脱敏、凭据、MCP 确认、原型污染、`rules:check`）。
- [ ] **G-REL-02 SBOM**：`build/legal/sbom.spdx.json` 含 `pi-coding-agent` / `pi-natives-*` / `puppeteer-core`。
- [ ] **G-REL-03 签名/公证**：Windows `signtool verify /pa`；mac `codesign --verify --deep --strict` + `spctl`（证书/账号就绪时）。
- [ ] **G-REL-04 六平台 CI**：安装/构建/矩阵/native 加载在六格 runner 全绿（R4-09 §7.2）。
- [ ] **G-REL-05 可观测**：压缩/native/MCP/OAuth/Rust 五域计数器与告警接线（R4-10 §6）。
- [ ] **G-REL-06 数据兼容**：旧读新/新读旧 fixture 不抛错，`aiu` NULL≠0。
- [ ] **G-REL-07 交付规范**：根 lock 未改、无 force-push、提交信息中文、脱敏通过。
- [ ] **G-REL-08 UI 冒烟**：13 步 + 明暗双主题人工/自动化核对通过。

---

## 6. 阻塞项与解除条件

| ID | 阻塞项 | 级别 | 解除条件 | 关联 |
|---|---|---|---|---|
| B-01 | 缺 Sir 启动授权 | 硬阻塞（流程） | 收到明确「启动 W0」指令 | 66:113、67:6 |
| B-02 | 文档版本/数量口径错误 | 硬阻塞（执行正确性） | §4 的 C-01/C-05/C-06/C-07/C-11 修正并复核 | C-01~C-11 |
| B-03 | 19.4.1 未发布 + darwin leaf 缺失 | 硬阻塞（P0-02/P0-11） | 引擎 19.4.1 发版且 darwin leaf 齐全，重跑 `npm view` | R3-07 §8 |
| B-04 | retainedPrompts 无来源位 | 硬阻塞（P1 retained） | 补 `IdeChatHistoryItem.attribution` 后再评估 | R3-02 §6.1 |
| B-05 | 更新链未签名 / 无公证账号 | 发版硬阻塞（存量） | Windows 证书 + Apple 账号 + 签名骨架落地 | R4-07 §7 |
| B-06 | 测试设施缺失 | PR 级阻塞 | 假 MCP/OAuth 回调/真实 sqlite/tokenizer mock 建成 | R4-03 §5 |
| B-07 | 产品决策未拍板 | PR 级阻塞 | D12（摘要默认输出）、D13（edit 多匹配）、D14（表单合并）、D15（digest 方案）有结论 | §3 |
| B-08 | 六平台/真机环境缺失 | 发版前阻塞 | CI runner 与真机确认清单具备 | R4-09 §7.3 |

---

## 7. 结论

1. **技术可行性成立**：W0 `19.4.0`、Rust R1-R4、P0 正确性链均有实测或原型证据支撑，**可 Go 启动 W0**。
2. **但当前不可直接开工**：66:113 / 67:6 仍是「不实施」，且 §4 存在 12 处口径不一致（含 1 处 P0 级 job slug 误导），必须先修文档再执行，避免按 `19.4.1` 或错误 worktree 数量落地。
3. **全量 P0/P1 不是一次性 Go**：P0-02、P0-11、retainedPrompts、R5 web reader 依赖未发版能力，保持 **No-Go/延后**；其余按 13 PR 分阶段推进。
4. **发版仍为 No-Go**：签名、公证、SBOM、六平台 CI 等 R4-07/R4-09 门禁未就绪，需在合并完成后单独走一遍 §5.4。
5. 建议下一步：先完成 B-01（授权）与 B-02（文档修正），再按 §5.1 逐项勾选启动 W0；W0 通过后按 §5.2/§5.3 推进 W1。

---

*证据边界：本文件仅汇总并审计既有 66/67/README 与 `phase11-r3-*`、`phase11-r4-*` 证据，未运行 build/test，未修改任何业务代码、上游仓库或其他文档。*
