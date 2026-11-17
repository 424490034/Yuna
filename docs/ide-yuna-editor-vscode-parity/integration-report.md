# 集成报告（五域并行开发 → 主仓集成）

> 本报告记录 `docs/ide-yuna-editor-vscode-parity/` 方案落地的集成阶段结果：跨域接线、门禁验证、行为对照与遗留项。
> 集成方式：主仓工作区直接并行（worktree 因 Windows 260 字符路径限制不可用，已与用户确认），域间以文件所有权硬隔离，改动统一由集成阶段校验。

---

## 一、集成范围与策略

| 项 | 说明 |
|---|---|
| 并行方式 | 五域智能体（A 桥 / B 分组 / C tab / D+E 展示 / F 面板）同工作区并行，文件所有权单点归属 |
| 接线阶段 | 两轮集成智能体（F 域接线、DE 域接线）+ 主智能体（编辑器链核心接线、typecheck 断层修复、Ctrl+Tab 改造） |
| 提交策略 | 全部改动保留在工作区，未提交（待用户确认后按域分批提交） |

---

## 二、跨域接线完成清单

### 2.1 编辑器实例桥（域 A）

| 接线项 | 落点 | 状态 |
|---|---|---|
| 保存成功 → 官方 didSave 事件 | `hooks/useFileOperations.ts` 写盘成功回调 → `notifyIdeDocumentSaved` | ✅ |
| 脏状态 → 官方 dirty 事件 | `AppMainWorkspace.onGroupEditorValueChange` → `notifyIdeDocumentDirtyChanged(model.uri.toString(), isDirty)` | ✅ |
| 资源串归一（file:// URL 与磁盘路径同源） | `extDocumentSaveBridge.normalizeResource`（含 scheme 按 `URI.parse`） | ✅ |
| 资源打开器装配（扩展 openEditor fallback → IDE tab 链路） | `AppMainWorkspace` 装配 `installIdeEditorOpener`（工作区相对/外部绝对双通道） | ✅ |
| 批量编辑落盘 fs 通道装配 | `AppMainWorkspace` 装配 `installWorkspaceEditFsBridge`（read/write/create/rename/delete/exists，工作区相对 + ext 根键） | ✅ |
| `getEditorServiceOverride` 真实回调 + editorGroups 映射 | `extensions/extHostEntry.ts`（域 A 交付，集成验证通过） | ✅ |

### 2.2 分组与 tab（域 B / C）

| 接线项 | 落点 | 状态 |
|---|---|---|
| sticky/selected/is-last-sticky 视觉类名 | `EditorTabItem` className + `EditorTabsControl` 末位 sticky 计算 | ✅ |
| `data-tab-id` 属性（多选捕获命中 tab slot 的契约） | `EditorTabItem` 根节点 | ✅ |
| tab 交互 props 透传链 | `EditorTabsControl` 导出 `EditorTabInteractionProps` → `EditorGroupView` → `EditorPartGrid` 单点装配 | ✅ |
| 双击 pin / Alt 悬停 Close Others | `AppMainWorkspace` tabInteractions：`pinTab` + `pickCloseOthersTargets` 关闭链 | ✅ |
| 滚轮切换（150ms 节流/Shift 门禁） | `useEditorTabInteractions.handleWheel`（返回消费布尔）+ `EditorTabsControl.onWheelSwitch(direction, shiftKey)` | ✅ |
| 拖拽悬停 1500ms 自动激活 | `notifyDragHover` 接线 | ✅ |
| tab 角标（markers 同源） | `useWorkspaceProblems` → `TabMarkerLike` 投影 → `markers` 传入 | ✅ |
| 序号/换行设置（showTabIndex/wrapTabs） | `editorTabSettings` 独立存键 + 变更事件回读（`TAB_INTERACTION_SETTINGS_CHANGED_EVENT`） | ✅ |
| 标签栏空白双击新建 | `fileMenuNewFile` 接线 | ✅ |
| Ctrl+Tab 按住预览（官方 quickNavigate 语义） | 工作区级 keydown/keyup 键序 + `EditorQuickSwitcher` overlay；`editorCommands` 直切绑定移除（避免双通道） | ✅ |
| 布局持久化 v2（preview/pinned/sticky/locked + v1→v2 迁移） | `editorLayoutStorage`（`saveEditorLayout` 接受 v1+v2，恢复侧迁移） | ✅ |

### 2.3 面包屑与活动栏（域 D+E）

| 接线项 | 落点 | 状态 |
|---|---|---|
| Alt+点击面包屑 → 右侧新组打开 | `AppMainWorkspace` aside 回调 → `addGroup('right')` + `openFileInTab({targetGroupId})` → `EditorPane.onOpenFileAside` → 面包屑 | ✅ |
| 活动栏 toggle 整体显隐 | `toggleSidebarVisibility` → `useEditorSidebarProps.onToggleSidebarCollapsed` → `EditorLeftSidebar` | ✅ |
| 扩展市场字段透传（icon/rating/verified/publishedDate） | 主进程 `extMarketClient` 映射 + 渲染层字段名对齐 | ✅ |

### 2.4 面板 / auxbar / 拖出窗口（域 F）

| 接线项 | 落点 | 状态 |
|---|---|---|
| Output 通道（37.3.3 无 output contribution，等价承接） | `extHostEntry` 展开 output override + 内置通道（Git/TS/ExtHost）+ consoleForward 双写 → `outputChannelRegistry` → Output 面板 | ✅（官方 RPC 不可达，等价链路） |
| 新窗 IPC 装配 | `IpcMainKey.IdeEditorWindowCreate` + `registerEditorWindowIpc()` 注册 + editorWindow 通道常量单一来源 | ✅ |
| tab 右键 Move/Copy into New Window | `onTabContextAction` → `useEditorDragOutWindow`（force 跳过窗口内误触判定） | ✅ |
| Problems 面板激活 | `EditorMainPanel` → `EditorBottomPanel`（folders/workspace/onOpenProblem），跳转复用 `openFileAtLocation` | ✅ |
| auxbar 挂载 + Move To | `ShellWorkspaceGrid` 新增可选 auxbar 列（不改既有五列）+ `AuxBarHost` + 模块级容器 store + 活动栏右键「移动到辅助侧栏」 | ✅ |
| i18n 文案键 | 中英成对补齐 10 键（Problems/Output/auxbar/侧栏移动） | ✅ |

---

## 三、集成阶段修复的跨域断层

| # | 断层 | 修复 |
|---|---|---|
| 1 | 域 B 类型升级后旧夹具/迁移内部未同步（22 个 TS 错误） | `pruneSnapshotGhostTabs` 泛型透传 v2 扩展字段；`sanitizeSavedLayoutV2` 去强转；`saveEditorLayout` 接受 v1+v2 联合；旧测试夹具改 `SavedEditorLayoutV1` + 补转发导出 |
| 2 | `groupDropEvents` 事件工厂签名不一致 | 移除无效 deps 参数，恢复单参直通 |
| 3 | `editorGroupDragZones` 测试类型注解滞后 | 修正为 `GroupDropRegionResult` 实际返回类型 |
| 4 | B 域多选捕获依赖 `data-tab-id`，域 C 组件未渲染该属性 | `EditorTabItem` 补属性（契约归位） |
| 5 | 域 A 新桥深入 ESM 依赖导致 `extHostEntry.test` 套件挂起 | 测试补 `event`/`lifecycle`/`bulkEditService` mock |
| 6 | `EditorGroupEmptyInteractions` 用例选择器引用不存在的 DOM 属性 | 选择器改 `[role="tab"]` |

---

## 四、最终门禁

| 门禁 | 结果 |
|---|---|
| `pnpm run typecheck`（全仓） | ✅ EXIT=0，0 错误 |
| jest（受影响域定向） | ✅ editor 38 套件/317 用例；sidebar+extensions+auxbar 49/357；extensions+utils 143 套件/1188 用例（含 extHostEntry 33 修复后全绿）；桥/面板/接线定向套件 5/83；tab 交互 6/59 |
| 定向 eslint（110 个改动文件） | ✅ 0 error（仅 2 条 AppMainWorkspace 既有 exhaustive-deps warning，非本次引入） |
| `pnpm run rules:check` | ✅ 三段全过（含注释溯源 9758 文件） |

> 说明：yuna 全域共计 482 个测试文件，全量单次运行超时；按 AGENTS「定向检查改动文件」口径，上表覆盖全部改动面及其邻接回归。

---

## 五、实机待核验清单（`pnpm run start:debug:ide` + 明暗双主题）

1. **扩展桥**：`vscode.window.activeTextEditor` / visibleTextEditors / selection / options 事件；`editor.edit`、applyEdit（含未打开文件落盘）、showTextDocument/revealRange；onDidSave/onDidChangeDirty。
2. **分组/tab**：四方向 overlay + 插入竖线 + 双击 pin + 脏点 hover + 滚轮/Shift 滚轮 + 1.5s 悬停切换 + Ctrl+Tab 按住循环/松开确认/Esc 取消 + badge 数字 + sticky 分界 + 多选顶条与批量关闭。
3. **面包屑**：图标段/浮层下钻/fuzzy/Alt 侧边组打开/右键复制路径/22px 行高。
4. **活动栏/扩展**：badge 三源、拖拽排序、右键隐藏/重置、扩展到辅助侧栏、列表项图标/评分/蓝勾降级、齿轮 Manage、排序过滤。
5. **面板/auxbar/新窗**：底部四 tab、Output 通道下拉与日志、Problems 跳转、最大化持久化、auxbar 默认列观感与拖宽/隐藏持久化、tab 右键 Move/Copy New Window、拖出窗口外释放开窗/窗口内不开窗。
6. **视觉**：明暗双主题下间距无粘连、无空白区块、无重复卡片/标题（AGENTS UI 完整性要求）。

---

## 六、遗留与后续

1. **新窗文档装载（L-1）**：`editorWindow=1` query 的渲染层文档装载链路未接入（域 A 装配面），Move/Copy New Window 当前不关闭旧 tab 防丢失。
2. **输出通道官方 RPC**：monaco-vscode 37.3.3 无 output contribution，扩展 `createOutputChannel` 仅提供本地登记落点；升级版本后回归官方链路。
3. **onWillSaveTextDocument**：IDE 保存不经官方 textFileService.save，参与链不可达，已降级为不发（onDidSave 可用）。
4. **左栏整栏折叠持久化**：`leftSidebarOpen` 仍为内存态，重启不保持（域 E 仅面板内折叠持久化）。
5. **Alt 侧边组打开不复用既有右组**（VS Code SIDE_GROUP 复用语义），每次新建右组。
6. **批量拖影像 / 批量 pin / 空组 Lock Group / Mac Shift 反转**：域 B 记录的能力边界。
7. **扩展待更新角标**：需「已装 vs 市场最新版本」比对通道（原 R2）。
8. **installCount 数据源**：Open VSX 仅返回 downloadCount，保持缺失降级。
9. **overlay offset 常量 35px**：可改为读取标签条实际高度（实机核对后决定）。
10. **实机走查与行为对照补录**：回归各域 behavior-report 的「待集成实机核验」项后，将结论回填报告。
