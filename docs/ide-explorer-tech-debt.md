# 资源管理器（Explorer）功能对照结论与技术债

> 对照基线：开源编辑器资源管理器源码（2026-11-13 第三轮审计）。
> 实现基线：分支 `ai/xuli/feat-ide-explorer-vscode-parity-2`，提交 `dd4d4ecd`。
> 登记模板：[rules/templates/tech-debt.md](./rules/templates/tech-debt.md)。

## 一、功能对照结论

### 1.1 已完整对齐的核心能力

| 维度 | 结论 |
| ------ | ---- |
| 树显示 | 文件/目录图标、git 着色与徽标、目录状态聚合与气泡、ignored 置灰、twistie、缩进参考线（none/onHover/always，缩进 4-40 可调）、compact folders、file nesting（含 `${capture}`/`${basename}`/`${extname}`/`${dirname}`、链式归并）、22px 行高虚拟滚动、符号链接标识、只读锁、粘性表头 |
| 排序 | default/mixed/filesFirst/type/modified/foldersNestsFiles 六模式；字典序 default/upper/lower/unicode 四态（含 type 扩展名变体）；反转；多根根排序（主根置首 + 参考根可拖） |
| 过滤 | files.exclude（glob + 取反 + 打开文件祖先豁免）、默认排除集、ignored 装饰开关、autoReveal 三态 + autoRevealExclude、树内查找（highlight/filter、fuzzy/contiguous、目录命中计数、512 上限、过滤平铺、历史） |
| 打开与选择 | 单击/双击、预览 sticky、中键固定、Ctrl+单击侧边、多选（Ctrl/Shift）、type-ahead、Space 预览保焦点、Enter 打开并传焦点、Ctrl+Shift+Enter、Ctrl+A、PageUp/PageDown、Esc 逐级清理 |
| 右键菜单 | 新建/打开到侧边/浏览器打开/在文件管理器显示/三项打开方式/终端/外部工具/文件夹内查找/复制路径与相对路径/剪切复制粘贴/重命名/删除（回收站与永久）/比较选中项/加入对话/参考根移除 |
| 拖拽 | 仓内移动、修饰键复制、多选整批、嵌套整组、外部导入、悬停展开、边缘自动滚动、压缩段落点、根重排确认、同名覆盖确认、单文件自动打开、拖出 uri-list 到编辑器区、跨窗口系统剪贴板路径写入 |
| 剪贴板 | 内部 cut/copy/paste、剪切半透明、Esc 取消、系统剪贴板导入（文件名清单确认、UNC 拒绝）、粘贴源缺失文案、粘贴后定位打开 |
| 新建/重命名/删除 | inline 输入、F2 三段选择、平台化重名校验、多级路径、失败保留编辑态、删除按类型/数量文案、不再询问、未保存与只读警告、回收站失败降级、loading |
| 撤销/重做 | 新建/重命名/移动/复制/导入可逆，批量单条，容量 20，enableUndo 与 confirmUndo 三档，工作区切换清空 |
| Open Editors | 预览斜体、dirty 圆点/关闭切换、未保存徽标跳转、中键关闭、关闭全部/保存全部、多组组头与组级保存/关闭、取消固定、行拖拽重排、三排序模式、拖出开档、外部投放、最小高度 |
| 多根工作区 | 添加/移除/重排/失联降级与错误标记、单根自动展开开关、参考根只读门禁 |
| 持久化与其他 | 展开态跨会话恢复（有界并发加载、失效键清理）、watcher 500ms 自动刷新、reveal、复制路径（分隔符可配、UNC 保留）、刷新、折叠全部、命令面板 8 条命令、13 项资源管理器设置 |

### 1.2 仍存在的残留缺口（功能级）

| 编号 | 缺口 | 证据 | 优先级 |
| ---- | ---- | ---- | ------ |
| GAP-1 | reveal 不会展开被折叠的嵌套父文件（`fileNestingExpand=false` 或手动折叠时，嵌套文件定位静默失败） | `useExplorerModel.ts` reveal 仅展开目录祖先；`flattenRows.ts` 隐藏折叠嵌套行 | P2 |
| GAP-2 | Open Editors「关闭组」按钮无 loading/禁用态（保存组已有） | `ExplorerOpenEditorsGroupHeader.tsx` 关闭组分支 | P3 |

### 1.3 有意分歧（经评估保留，不视为缺口）

| 能力 | 分歧内容 | 保留理由 |
| ---- | -------- | -------- |
| 只读 glob | 本实现支持「祖先命中 include 即只读」（`**/dist` 即可覆盖子树）；对照实现要求显式 `**/dist/**` | 降低配置成本，属超集语义 |
| 多根嵌套 | 本实现拒绝把已有根的祖先/后代再作为参考根；对照实现允许并取最长前缀 | 本项目参考根身份与写门禁依赖根唯一性 |
| 目录截断 | 单目录超过 500 条截断并提示；对照实现全量加载靠虚拟化 | 主进程 listDir 需要传输保护，避免超大目录卡顿 |
| confirmUndo 矩阵 | 本实现 verbose=每次/ default=批量/ light=不确认；对照实现按操作类型细分 | 语义更直观，已文档化 |
| 删除撤销 | 删除（回收站/永久）不可撤销；对照实现可撤销（5MB 上限、目录仅重建空壳） | 回收站项无法可靠还原，宁可不提供假撤销 |
| Open Editors minVisible | 本实现作为列表最大可见行数；对照实现作为同容器多视图时的最大高度基准 | 面板为固定分区，无多视图容器语义 |
| 排序偏好存储 | 排序/字典序/Open Editors 排序存 localStore；对照实现为设置项 | 属视图层偏好，不入设置同步 |
| 扩展生态 | Timeline / Chat / Share / Testing / 扩展菜单（`explorer/context`）/ 文件操作参与者（willCreate 等）/ FileDecorationProvider 扩展 API / Web 下载上传 / Workspace Trust | 属扩展或平台层能力，编辑器核心只需菜单宿主与装饰消费；当前产品无对应扩展体系 |

## 二、技术债登记

### 2.1 规模与组织

| 编号 | 日期 | 描述 | 影响范围 | 优先级 | 状态 |
| ---- | ---- | ---- | -------- | ------ | ---- |
| TD-001 | 2026-11-13 | `ExplorerTree.tsx` 1903 行（规范 250 行），含模型接线、拖拽、剪贴板、删除、键盘、8 类弹窗与 a11y | 资源管理器树 | P1 | 待处理 |
| TD-002 | 2026-11-13 | 超长文件：`useExplorerModel.ts` 789、`useExplorerDragDrop.ts` 744、`useExplorerMutations.ts` 604、`useExplorerDeleteFlow.ts` 309、`EditorLeftSidebar.tsx` 1711、`EditorSettingsPanel.tsx` 1400、`AppMainWorkspace.tsx` 10748 | explorer 与侧栏/工作区 | P1 | 待处理 |
| TD-003 | 2026-11-13 | 主进程 `workspaceRpc.ts` 3389 行单文件 switch 承载全部 workspace/fs RPC | 主进程文件服务 | P1 | 待处理 |
| TD-004 | 2026-11-13 | 只读判定四处以上重复求值（树内、rowPolicy、侧栏、导入门禁、mutations），已出现语义漂移风险 | 只读门禁与行锁 | P1 | 待处理 |
| TD-005 | 2026-11-13 | 导入覆盖选项双份类型（`types.ExplorerImportOptions` 与 `importOverwrite.ExplorerImportOptionsWithOverwrite`），靠强转读取 | 仓外导入 | P2 | 待处理 |
| TD-006 | 2026-11-13 | 死导出 11 个：`collectNestedRels`、`shouldBypassNesting`、`hasReadonlyGlobs`、`createReadonlyRelChecker`、`compareFileNamesDefault`、`compareFileExtensionsDefault`、`countMatchesInChildren`、`getExplorerUndoJournalSnapshot`、`subscribeExplorerUndoJournal`、`canUndoExplorerAction`、`canRedoExplorerAction`、`parseExplorerDragPayload`（零生产引用，仅测试） | explorer 内核 | P2 | 待处理 |
| TD-007 | 2026-11-13 | 死字段/无效成员：`useExplorerModel.isTruncated`（返回值无人消费）、`ExplorerInlineInput.errorText` 死 prop、`ExplorerSearchResult` 死类型、`yuna-explorer-guides-*` 无 CSS 选择器的无效 class | 树与内联输入 | P2 | 待处理 |
| TD-008 | 2026-11-13 | `explorer/utils/saveTabs.ts` 使用 `eslint-disable no-console`，违反仓库禁用 eslint 注释规则 | 批量保存 | P2 | 待处理 |
| TD-009 | 2026-11-13 | 保存链路两套：`saveTabs.ts` 与 `useFileOperations.ts` 各自写盘/基线/清脏，语义存在偏差风险 | Open Editors 保存 | P2 | 待处理 |
| TD-010 | 2026-11-13 | 根失效状态两套（`rootErrorKeys` 与 `missingRootKeys`）并行，渲染期合并判断 | 多根失联展示 | P3 | 待处理 |
| TD-011 | 2026-11-13 | 树键手工拼接 `${rootKey}:${rel}` 多处存在，与 `expandKey()` 不统一 | 模型/拖拽/树 | P3 | 待处理 |
| TD-012 | 2026-11-13 | 路径解析五处分叉（扩展名/basename/dirname/parentRel），未共用工具 | explorer 内核 | P3 | 待处理 |
| TD-013 | 2026-11-13 | Open Editors 排序派生两份（组件内 `sortedTabs` 与 `buildOpenEditorsRows` 内部再排），分组下 `tabIdList` 与渲染顺序可能不一致 | Open Editors | P3 | 待处理 |
| TD-014 | 2026-11-13 | 撤销 UI 未闭环：日志提供订阅/快照/可用性查询但无按钮或菜单消费；同时说明撤销仅键盘可达 | 资源管理器撤销 | P3 | 待处理 |
| TD-015 | 2026-11-13 | 撤销能力边界：删除不可撤销、导入无重做、覆盖导入不记录、日志仅内存且上限 20 | 资源管理器撤销 | P2 | 待处理（已知限制） |
| TD-016 | 2026-11-13 | 只读 glob 仅渲染层校验，主进程 RPC 未读取该设置，直接调用可绕过 | 写入门禁 | P2 | 待处理 |
| TD-017 | 2026-11-13 | 覆盖导入与根重排确认弹窗依赖 15s 安全兜底关闭（导入链路缺完成回调） | 拖拽确认 | P2 | 待处理 |
| TD-018 | 2026-11-13 | 展开态持久化：上限 2000 键按写入顺序淘汰，单键 4096 字符，无版本迁移 | 树状态持久化 | P3 | 待处理 |
| TD-019 | 2026-11-13 | 压缩链段落点的投放确认文案未展示真实段名（接口已预留 `segmentIndex`，未接线） | 拖拽确认 | P3 | 待处理 |
| TD-020 | 2026-11-13 | 主根行可拖拽但投放必被拒（观感残留） | 树拖拽 | P3 | 待处理 |
| TD-021 | 2026-11-13 | 系统剪贴板读写失败静默（平台不支持时无提示） | 跨窗口粘贴 | P3 | 待处理 |
| TD-022 | 2026-11-13 | 跨窗口仓内拖拽不支持：在途载荷为模块级变量，`parseExplorerDragPayload` 无生产调用 | 拖拽 | P3 | 待处理 |
| TD-023 | 2026-11-13 | 设置键名与对照实现存在系统性差异（点号嵌套扁平化；`files.exclude` 归入 explorer 前缀；排序偏好不入设置面板），设置同步不覆盖排序偏好 | 设置模型 | P3 | 待处理（文档化） |
| TD-024 | 2026-11-13 | `foldersNestsFiles` 排序依赖 `fileNesting.enabled`（嵌套未启用时退化为目录优先） | 排序 | P3 | 待处理 |
| TD-025 | 2026-11-13 | GAP-1：reveal 不展开折叠的嵌套父文件 | 树定位 | P2 | 待处理 |
| TD-026 | 2026-11-13 | GAP-2：Open Editors 关闭组无 loading | Open Editors | P3 | 待处理 |

### 2.2 测试薄弱点

| 编号 | 日期 | 描述 | 优先级 | 状态 |
| ---- | ---- | ---- | ------ | ---- |
| TD-027 | 2026-11-13 | 无测试：`EditorOpenEditorsSection`（限高）、`ExplorerOpenEditorsHeader`/`GroupHeader`、`useOpenEditorsDrag` hook、系统剪贴板导入确认链路、根重排确认、命令面板 8 条命令启用门控、侧栏空白拖入追加根、根行 Ctrl+C/X 禁止、`useExplorerUndoKeys` 的 light 档、`useClipboardFilePaths`/`useWriteClipboardFilePaths` | P2 | 待处理 |
| TD-028 | 2026-11-13 | 缺失：折叠嵌套文件 reveal 用例、覆盖导入失败回滚用例（主进程已有，渲染层缺）、拖拽 autoOpenDroppedFile 端到端 | P3 | 待处理 |

### 2.3 处理记录

| 编号 | 处理日期 | 处理方式 | 关联子任务 |
| ---- | -------- | -------- | ---------- |
| — | — | — | — |

## 三、处理建议

1. **第一批（P1，结构性）**：TD-001/002/003 拆分 —— `ExplorerTree` 按「行渲染 / 拖拽 / 剪贴板 / 删除 / 键盘 / 弹窗」拆子组件与 hooks；`useExplorerModel` 拆持久化与恢复；`workspaceRpc` 按 fs / workspace / git / import 拆路由文件。
2. **第二批（P1，正确性）**：TD-004 只读判定单点化（`explorerReadonly` 为唯一实现，其余调用）；TD-016 主进程补只读 glob 校验或明确降级为渲染层约束。
3. **第三批（P2，闭环）**：TD-025 reveal 嵌套父展开、TD-026 关闭组 loading、TD-017 完成回调、TD-006/007 死代码清理、TD-008 移除 eslint 注释、TD-005 合并导入选项类型、TD-009 保存链统一。
4. **第四批（P3，一致性）**：TD-010 至 TD-024 归并状态键、统一路径工具、排序派生单源、撤销 UI、持久化迁移、文案与观感。
5. **测试**：TD-027/028 随对应功能改动补齐，最低要求覆盖新增的确认链路与命令门控。

## 四、生命周期说明

规范见 [rules/review-acceptance.md](./rules/review-acceptance.md)「6.4 技术债生命周期」：

```
登记 → 待处理 → 新子任务触发评估 → 决定处理/延后 → 处理完成 → 关闭
```

- 技术债不阻塞当前子任务验收通过；
- 变更回顾时统计技术债总量与处理率。
