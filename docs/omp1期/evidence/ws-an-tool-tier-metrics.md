# WS-AN 工具档位灰度效果度量（AN4）

> 工作流：四期计划 WS-AN（docs/omp1期/32-四期计划.md 第 22 节）。
> 基线口径：**39 顶层工具 / tools 段 54,733B**（2026-10-28 wire dump，32 号文档 §22 现状节）。
> 本文数据来源：`buildIdeNativeToolEntries` 真实装配产物 × `computeXdevMountPlan`
> 挂载计划对比（与请求装配同源的 definition 视图：`{description, jsonSchema}` 序列化字节数）。
> 外移子集：`ast_grep`（WS-AN AN1 保守子集，唯一登记 `DISCOVERABLE_TOOL_NAMES` 的内置工具）。

## 1. 外移子集清单

| 工具名 | 档位来源 | 挂载形态 | 审批档 |
|---|---|---|---|
| ast_grep | `DISCOVERABLE_TOOL_NAMES` 档表登记 + `ideNativeTools` 条目显式 `loadMode:'discoverable'` 声明（双通道同口径） | `xd://ast_grep` 设备（read xd:// 发现 → docs → write 派发） | read（只读检索面） |

暂缓外移候选（保持 essential 顶层，见 AN1 验收与档表注释）：`debug` / `lsp` / `lsp_diagnostics` / `memory_read`——
依赖只读会话模式设备传输补齐与 debug 审批门接入设备档位管线后另批外移。

豁免名单（`XDEV_KEEP_TOP_LEVEL`）与传输工具（`read`/`write`）无论档位恒留顶层。

## 2. IDE 原生装配面（9 工具）前后对比

数据为真实 jest 装配产物（`workspaceRoot=os.tmpdir()`，描述未按模型刷新的 catalog 基准）：

| 指标 | 灰度前（xdev 关） | 灰度后（xdev 开） | 变化 |
|---|---|---|---|
| IDE 原生顶层工具数 | 9 | 8 | -1（ast_grep 外移） |
| IDE 原生工具段字节 | 13,262 B | 11,139 B | **-2,123 B（-16.0%）** |

外移条目 `ast_grep` 工具段字节数：1,930 B（description 1,399 B + schema 480 B + 序列化包装 ~51 B，与
`ide-tool-catalog.json` 条目字节数吻合）。

## 3. 折算到 wire 全量基线

按 §22 基线（39 顶层 / tools 段 54,733B）静态折算：

| 指标 | 基线 | 灰度后折算 | 变化 |
|---|---|---|---|
| 顶层工具数 | 39 | 38 | -1 |
| tools 段字节 | 54,733 B | ≈52,610 B | ≈-2,123 B（≈-3.9%） |

> 折算说明：外移子集仅 ast_grep 一个条目，其 wire 字节数为常量（catalog dump 同源），
> 从 tools 段减去即得目标值。基线 dump 中 ast_grep 的实际字节数可能因模型分档描述刷新
> 略有浮动（±百字节内），不影响「下降可核」结论；后续 CDP e2e wire dump 复测时以实测为准回填。

## 4. 键序与前缀缓存

- 顶层键序 = 原集键序过滤（`computeXdevMountPlan` 按原序遍历，不重排），单测
  `ideXdevMountPlanCore.test.ts`「外移后剩余顶层键序保持不重排」以 JSON 序列化逐字节比对断言。
- `agent.xdevTools=false` 回退：`topTools` 返回原集**同一引用**，mounted/removed 为空，
  wire 工具段与现状逐字节一致（单测「灰度回退：关闭时档表工具留顶层（原集同引用）」）。

## 5. 同轮发现可达性（AN2 单测链）

`ideXdevCore.test.ts`「发现→文档→执行同轮闭环」：read xd:// 清单列出挂载设备 →
read xd://ast_grep 渲染 docs + JSON Schema → write xd://ast_grep 同轮派发执行成功。
系统段直调回归指引（AN3）：清单尾部含「familiar tool absent → read xd:// → write xd://<tool>」文案（同文件断言）。

## 6. 度量方法备注

- definition 视图序列化口径：`JSON.stringify({description, schema: asSchema(inputSchema).jsonSchema})`
  按工具名聚合后取 UTF-8 字节数，与请求装配（`ideToolSetDefinitionStability.test.ts` 的
  `defSignature`）同构。
- 复测命令（临时脚本已删，可按 §2 口径重建）：`buildIdeNativeToolEntries` →
  `computeXdevMountPlan({tools, xdevEnabled:true})` → 两侧 `topTools`/原集按上述视图序列化。
