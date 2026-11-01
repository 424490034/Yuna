# WS-AN 工具档位灰度效果度量（AN4）

> 工作流：四期计划 WS-AN（docs/omp1期/32-四期计划.md 第 22 节）。
> 基线口径：**39 顶层工具 / tools 段 54,733B**（2026-10-28 wire dump，32 号文档 §22 现状节）。
> 本文数据来源：`buildIdeNativeToolEntries` 真实装配产物 × `computeXdevMountPlan`
> 挂载计划对比（与请求装配同源的 definition 视图：`{description, jsonSchema}` 序列化字节数）。
> 本轮度量日期：2026-11-01（四工具外移批次；度量脚本按 §6 口径重建，跑完即删）。
> 外移子集：`ast_grep` + `debug` / `lsp` / `lsp_diagnostics` / `memory_read`（五项，全部登记 `DISCOVERABLE_TOOL_NAMES`）。

## 1. 外移子集清单

| 工具名 | 档位来源 | 挂载形态 | 审批档 |
|---|---|---|---|
| ast_grep | `DISCOVERABLE_TOOL_NAMES` 档表登记 + `ideNativeTools` 条目显式 `loadMode:'discoverable'` 声明（双通道同口径） | `xd://ast_grep` 设备（read xd:// 发现 → docs → write 派发） | read（只读检索面） |
| debug | 档表登记 + native DAP 条目 `loadMode`/`approvalTier` 声明（注册点先于 xd 挂载计划，代理条目被覆盖后参与挂载） | `xd://debug` 设备 | 参数化：只读 action（output/threads/stack_trace/scopes/variables/disassemble/read_memory/loaded_sources/modules/sessions）→ read；其余与非法/缺省 action → exec（fail-closed） |
| lsp | 档表登记 + 条目 `loadMode`/`approvalTier` 声明 | `xd://lsp` 设备 | 参数化：只读 action（diagnostics/definition/type_definition/implementation/references/hover/symbols/status/capabilities）→ read；写类与非法/缺省 action → exec（fail-closed） |
| lsp_diagnostics | 档表登记 + 条目 `loadMode` 声明 | `xd://lsp_diagnostics` 设备 | read（纯只读） |
| memory_read | 档表登记 + 条目 `loadMode` 声明 | `xd://memory_read` 设备 | read（纯只读） |

只读会话设备传输位（本批次补齐）：plan/ask/debug 模式与智能体策略收敛剥离顶层 `write` 后，
按线程运行时补 `device-only write` 合成（主轮 / seance / explore / 团队专家与规划面）；
只读 scope 门对 `device` 档开口但收窄到**挂载集**（未挂载的顶层激活副作用工具不可达），
审批仍由 `deviceWriteTier` 按设备档位把关：read 档免审，write/exec 档在无审批通道时失败关闭；
debug 模式额外接入审批卡，执行类 action（launch/continue 等）经用户批准后执行。

副作用内建档位兜底（本批次补齐）：命令/终端/桌面操控族（bash/run_command/terminal/browser/
computer/playwright）→ exec，其余只读模式剥离名单工具 → write；两者未自声明时不再回落 read。
关闸回退（`agent.xdevTools=false`）时 debug 保持顶层直调，执行类 action 在同一分级门送审。

豁免名单（`XDEV_KEEP_TOP_LEVEL`）与传输工具（`read`/`write`）无论档位恒留顶层。

## 2. IDE 原生装配面（9 工具）前后对比

数据为真实 jest 装配产物（`workspaceRoot=os.tmpdir()`，描述未按模型刷新的 catalog 基准）：

| 指标 | 灰度前（xdev 关） | 灰度后（xdev 开） | 变化 |
|---|---|---|---|
| IDE 原生顶层工具数 | 9 | 7 | -2（ast_grep、debug 外移） |
| IDE 原生工具段字节 | 13,313 B | 8,301 B | **-5,012 B（-37.6%）** |

挂载条目字节：`ast_grep` 2,011 B + `debug`（代理条目）3,001 B = 5,012 B。

> 口径说明：本节测的是 `buildIdeNativeToolEntries` 单独装配面。生产装配中 `debug` 由
> `ideChatService` 的 native DAP 条目在挂载计划之前覆盖代理条目，wire 实际扣减的 debug
> 字节以 §3 的 native 条目口径为准（4,141 B）。

## 3. 折算到 wire 全量基线

按 §22 基线（39 顶层 / tools 段 54,733B）静态折算（五项外移，definition 视图字节）：

| 外移工具 | 定义视图字节 |
|---|---|
| ast_grep | 2,011 B |
| debug（native DAP 条目） | 4,141 B |
| lsp | 1,775 B |
| lsp_diagnostics | 457 B |
| memory_read | 418 B |
| **合计** | **8,802 B** |

| 指标 | 基线 | 灰度后折算 | 变化 |
|---|---|---|---|
| 顶层工具数 | 39 | 34 | -5 |
| tools 段字节 | 54,733 B | ≈45,931 B | ≈-8,802 B（≈-16.1%） |

> 折算说明：外移子集的 wire 字节数取 definition 视图常量（与请求装配同源），
> 从 tools 段减去即得目标值。基线 dump 中各条目的实际字节数可能因模型分档描述刷新
> 略有浮动（±百字节内），不影响「下降可核」结论；后续 CDP e2e wire dump 复测时以实测为准回填。
> 关闸回退（`agent.xdevTools=false`）时五项全部回顶层，tools 段与基线逐字节一致。

## 4. 键序与前缀缓存

- 顶层键序 = 原集键序过滤（`computeXdevMountPlan` 按原序遍历，不重排），单测
  `ideXdevMountPlanCore.test.ts`「外移后剩余顶层键序保持不重排」以 JSON 序列化逐字节比对断言。
- 只读会话补回的 `device-only write` 追加在工具集尾部（静态段前缀字节不变，
  仅动态尾区域增长），单测 `ideToolTierExternalizeWiring.test.ts` 锁定注入位于
  策略收敛之后、无头工具门之前。
- `agent.xdevTools=false` 回退：`topTools` 返回原集**同一引用**，mounted/removed 为空，
  wire 工具段与现状逐字节一致（单测「灰度回退：关闭时档表工具留顶层（原集同引用）」）。

## 5. 同轮发现可达性（AN2 单测链）

- `ideXdevCore.test.ts`「发现→文档→执行同轮闭环」：read xd:// 清单列出挂载设备 →
  read xd://ast_grep 渲染 docs + JSON Schema → write xd://ast_grep 同轮派发执行成功。
- 系统段直调回归指引（AN3）：清单尾部含「familiar tool absent → read xd:// → write xd://<tool>」文案。
- 四工具档位用例：`ideXdevRuntimeTier.test.ts`「四工具外移的参数化设备档位（debug/lsp）」
  断言 `{action:'variables'}→read`、`{action:'launch'}→exec`、缺 action→`exec`（fail-closed）。
- 只读门 device 档开口：`ideUrlDispatch.test.ts`「只读模式 device 档放行，非白名单 scope 仍拒」。
- plan 提示词设备发现口径：`ideToolTierExternalizeWiring.test.ts` D 组锁定代码 fallback 与
  `resources/builtin-prompts/mode/plan.md` 目录文本同步。

## 6. 度量方法备注

- definition 视图序列化口径：`JSON.stringify({description, schema: asSchema(inputSchema).jsonSchema})`
  按工具名聚合后取 UTF-8 字节数，与请求装配（`ideToolSetDefinitionStability.test.ts` 的
  `defSignature`）同构。
- 复测命令（临时脚本已删，可按本节口径重建）：
  - §2：`buildIdeNativeToolEntries({workspaceRoot: os.tmpdir(), ...mock client})`
    → 两侧 `Object.values` 求和 / `computeXdevMountPlan({tools, xdevEnabled:true, declaredModes})`
    两侧 `topTools` 求和。
  - §3：`buildIdeToolSet(os.tmpdir())`（关闸，四工具留顶层）→ 逐工具 `defSignature` 求字节。
