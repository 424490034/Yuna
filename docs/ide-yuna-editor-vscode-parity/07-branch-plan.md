# 分支计划与任务分解

> 五域全并行（已确认）；全部基于 `vite` 拉出；TDD 强制；每分支独立 PR 合 `vite`。
> 冲突控制、验收基线见 [00-overview.md](./00-overview.md) §4。

---

## 分支 1：`feat/ide-ext-editor-bridge`（域 A）

**范围**：编辑器实例注册表、活动编辑器投影、editorService/editorGroupsService 桥、保存事件桥、bulkEdit 落盘桥。
**规范**：[01-editor-bridge-and-sync.md](./01-editor-bridge-and-sync.md)

| # | 任务 | TDD | 预估 |
|---|---|---|---|
| A-1 | `utils/monacoEditorRegistry.ts` + EditorPane 挂载/卸载/path 更新登记 | 纯函数测试 | 0.5d |
| A-2 | `utils/activeEditorProjection.ts`（投影规则 1-4） | 纯函数测试 | 0.5d |
| A-3 | `extensions/extEditorServiceBridge.ts` resolveIdeCodeEditor + `getEditorGroupsServiceOverride` 挂载与组映射 | 集成验证 | 1.5d |
| A-4 | extHostEntry 接线 + 官方链路逐项验证（A2.2 表格 7 项，CDP demo 扩展） | 实机 | 1d |
| A-5 | `extensions/extDocumentSaveBridge.ts` 保存/脏桥 + onWillSave 可达性确认（不可达则记录降级） | 集成 | 1d |
| A-6 | `extensions/extWorkspaceEditBridge.ts` bulkEdit 落盘 + createFile/rename/delete 映射 explorer mutations | 纯函数+集成 | 1d |
| A-7 | 验收清单过一遍 + 双主题 + lint/typecheck/rules:check | 实机 | 0.5d |

**合计 ≈ 6d**

---

## 分支 2：`feat/ide-ext-editor-groups-parity`（域 B）

**范围**：overlay、sticky 区、多选、持久化 v2、空组交互。
**规范**：[02-editor-groups.md](./02-editor-groups.md)

| # | 任务 | TDD | 预估 |
|---|---|---|---|
| B-1 | `utils/editorGroupDragZones.ts` 命中矩阵纯函数 + `useEditorGroupDrag.ts` 状态投影 | TDD | 1d |
| B-2 | `EditorDropOverlay.tsx` 视觉层 + 令牌 + 双主题 | smoke | 0.5d |
| B-3 | sticky 模型（useEditorGroups）+ stick/unstick/边界拖拽 + 分界线 + pinnedTabSizing | TDD | 1.5d |
| B-4 | 多选模型（selection/toggle/range/clear）+ 多选视觉 + 批量操作 + 多选拖影像 | TDD | 1.5d |
| B-5 | 布局持久化 v2（SavedEditorLayout + migrateLayoutV1ToV2 + sanitize 扩字段） | TDD | 0.5d |
| B-6 | 空组双击/中键/右键菜单 | smoke | 0.5d |
| B-7 | 验收 + 双主题 + 门禁 | 实机 | 0.5d |

**合计 ≈ 6d**

---

## 分支 3：`feat/ide-ext-editor-tabs-parity`（域 C）

**范围**：tab 单元交互全集（双击/脏点/竖线/滚轮/悬停切换/Ctrl+Tab overlay/badge/菜单/设置项）。
**规范**：[03-editor-tabs.md](./03-editor-tabs.md)

| # | 任务 | TDD | 预估 |
|---|---|---|---|
| C-1 | 双击 pin + Alt 悬停 Close Others | smoke | 0.5d |
| C-2 | 脏点语义重构（active 圆点替代关闭钮 + hover 切换） | smoke | 0.5d |
| C-3 | `utils/tabInsertEdge.ts` + 插入竖线视觉（dragover 状态提升） | TDD | 1d |
| C-4 | 滚轮切换模式 + 1.5s 悬停切换 + 节流 | TDD（节流） | 0.5d |
| C-5 | Ctrl+Tab 快速切换 overlay（状态机 + EditorQuickSwitcher） | TDD | 1.5d |
| C-6 | tab badge（aggregateTabMarkers + 渲染） | TDD | 1d |
| C-7 | tab 栏空白交互 + 菜单补齐 + New Window 菜单占位 | smoke | 0.5d |
| C-8 | 设置项（showTabIndex/wrapTabs/scrollToSwitchTabs 等）+ 持久化 | TDD | 0.5d |
| C-9 | 验收 + 双主题 + 门禁 | 实机 | 0.5d |

**合计 ≈ 6.5d**

---

## 分支 4：`feat/ide-ext-editor-display-parity`（域 D+E）

**范围**：面包屑全集、活动栏 badge/交互、扩展视图 UI 1:1。
**规范**：[04-breadcrumbs.md](./04-breadcrumbs.md)、[05-activitybar-sidebar-extensions-view.md](./05-activitybar-sidebar-extensions-view.md)

| # | 任务 | TDD | 预估 |
|---|---|---|---|
| DE-1 | 面包屑图标段 + 符号链 reveal 投影（`breadcrumbReveal.ts`） | TDD | 1d |
| DE-2 | picker 升级（树下钻/fuzzy/图标/Alt 侧边打开/右键复制） | smoke | 1d |
| DE-3 | 面包屑设置项 + 22px 视觉对齐 | smoke | 0.5d |
| DE-4 | 活动栏 badge（`activityBadge.ts` + 三数据源接线） | TDD | 1d |
| DE-5 | 活动栏拖拽排序/右键菜单/toggle 行为 + 持久化 | smoke | 1d |
| DE-6 | 扩展列表项重排（图标/安装量/评分/蓝勾/publisher/描述，降级策略） | smoke | 1d |
| DE-7 | 齿轮 Manage 菜单（禁用/启用/卸载/复制 ID/版本） | smoke | 0.5d |
| DE-8 | 排序过滤菜单 + 详情头部 + nodeServer 字段透传 | smoke | 0.5d |
| DE-9 | 验收 + 双主题 + 门禁 | 实机 | 0.5d |

**合计 ≈ 7d**

---

## 分支 5：`feat/ide-ext-panel-auxbar-parity`（域 F）

**范围**：通用底部面板、Output 通道、辅助侧栏通用化、拖出窗口。
**规范**：[06-panel-auxbar-dragout.md](./06-panel-auxbar-dragout.md)

| # | 任务 | TDD | 预估 |
|---|---|---|---|
| F-1 | EditorBottomPanel 重构 PanelHost + 面板注册表 + terminal/debug 迁入（回归确认） | smoke | 1d |
| F-2 | ProblemsPanel（markers 同源聚合复用） | smoke | 0.5d |
| F-3 | `outputChannelRegistry.ts` + Output 面板 + `getOutputServiceOverride` 挂载 + consoleForward 双写 | TDD | 1.5d |
| F-4 | 面板最大化/双击分隔条/右键菜单/持久化 | smoke | 0.5d |
| F-5 | auxbar 容器注册表 + AuxBarHost + Agent 等内置容器迁入 | smoke | 1.5d |
| F-6 | auxbar 交互（把手/宽度持久化/活动栏 Move To 联动）+ 扩展容器 webview 可达性验证 | smoke+实机 | 1d |
| F-7 | `dragOutWindow.ts` 释放点判定 + IPC 窗口创建 + move/copy 语义 + 模型所有权转移 | TDD+实机 | 2d |
| F-8 | 验收 + 双主题 + 门禁 | 实机 | 0.5d |

**合计 ≈ 8d**

---

## 汇总

| 分支 | 预估 |
|---|---|
| 域 A 桥 | 6d |
| 域 B 分组 | 6d |
| 域 C tab | 6.5d |
| 域 D+E 展示 | 7d |
| 域 F 面板/auxbar/新窗 | 8d |
| **总计（全并行）** | **≈ 8 天自然日（人力 5 路并行为 33.5 人日）** |

## 全局收尾

- [ ] 五分支全部合入 vite 后：跑全量 `pnpm run typecheck` + ide 全量 jest + `pnpm run rules:check`。
- [ ] VS Code 实机对照走查（对照本目录各域验收清单全项）+ 明暗双主题全量走查。
- [ ] **行为对照记录归档确认**：五份 `<分支名>-behavior-report.md` 齐备（00 §4.2 强制项），交互一致五要素（00 §1.3）逐要素确认；不一致项已修复或经用户确认豁免。
- [ ] UI 完整性检查交付说明：列出核对页面与结论（AGENTS.md 强制要求）。
- [ ] 归档：更新本目录文档状态（完成标记），沉淀技术债清单（如有）至 `docs/ide-editor-tech-debt.md`（若新建沿用 explorer-tech-debt 范式）。
