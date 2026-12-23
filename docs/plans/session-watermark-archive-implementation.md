# 会话水位线与完整归档体验实施计划

> 设计依据：`docs/plans/session-watermark-archive-design.md`。实现期间按任务顺序推进，在每个核心逻辑单元落码前先补失败测试。

**目标：** 在两个会话入口落地 DSH 水位线和完整归档体验。

**架构：** 共享归档集继续由主进程 DSH 工作区登记簿持有；主进程补齐活动详情和归档顺序，渲染层从工作区快照订阅归档集，以纯函数派生筛选、水位线和归档行状态。

**技术栈：** React、TypeScript、styled-components/CSS 主题令牌、Jest、React Testing Library、Electron nodeServer RPC。

## 全局约束

- 不新增任何 `any`、内联样式、硬编码颜色或字号；样式使用 `--void-*` 或当前主题令牌。
- 核心逻辑改动必须配套 Jest 测试；每个文件和函数使用简洁中文注释，不写参考项目溯源。
- 用户可见入口不再调用 `threads:delete`；内部维护通道暂不删除。
- 所有归档点击操作在请求期间禁用或忽略重复提交；不建立新的渲染层常驻连接。
- 对外仍使用既有 DSH 工作区命令，不改官方插件接口、配置、数据目录。
- 同一次改动涉及的 lint、typecheck、test、build 串行执行。

## Task 1：共享归档层与活动协议

**文件**

- 修改 `src/main/utils/nodeServer/server/ideAsync/dshWorkspaceRegistry.ts`
- 修改 `src/main/utils/nodeServer/server/ideAsync/dshWorkspaceRpc.ts`
- 修改 `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`
- 修改 `src/main/utils/aiRuntime/ide/chat/sessionPinPersistence.ts`
- 修改 `src/main/utils/aiRuntime/ide/chat/asyncJobManagerCore.ts`
- 修改 `src/main/utils/aiRuntime/ide/chat/ideAsyncJobs.ts`
- 新增 `src/main/utils/nodeServer/server/ideAsync/__tests__/dshWorkspaceArchiveRegistry.test.ts`
- 新增 `src/main/utils/nodeServer/server/ideAsync/__tests__/dshWorkspaceArchiveRpc.test.ts`

**接口**

```ts
export interface DshWorkspaceActivityItem { readonly id: string; readonly label?: string }
export interface DshWorkspaceActivity { readonly kind: string; readonly items?: readonly DshWorkspaceActivityItem[] }
export interface DshWorkspaceArchiveDetails {
  readonly activity?: readonly DshWorkspaceActivity[];
  readonly sessions?: readonly { readonly sessionId: string; readonly activity: readonly DshWorkspaceActivity[] }[];
}
export interface DshWorkspaceSessionProvider {
  list(): readonly DshWorkspaceSessionView[];
  listActivity(sessionId: string): Promise<readonly DshWorkspaceActivity[]>;
  stopActivity(sessionId: string): Promise<void>;
}
```

- 子任务活动来自子代理任务视图，后台任务来自异步任务管理器，定时提醒来自调度器中绑定该线程且已启用的任务，回合来自运行中的主线程/团队/终端回合。
- 普通归档先检查活动；确认归档先写入归档并清置顶，再发出停止请求；停止失败仅在日志中记录。
- 批量归档一次检查全部未归档成员；任一活动则携带会话语义详情拒绝且不写入。
- 归档写入和清置顶失败时补偿回滚，且不发出停止。
- RPC 的失败响应携带 `details`，保留 `workspace/session-active` 与 `workspace/sessions-active` 的结构化错误详情，并在成功时广播刷新。

**测试步骤**

1. 先写 registry 测试：空闲归档、清置顶、取消归档不恢复置顶、幂等、活动拒绝、停止前已持久化、停止失败保留归档、批量空转/拒绝/成功、写入失败补偿。
2. 运行测试确认因缺少实现而失败；实现 registry 后重跑通过。
3. 补 RPC 测试：归档成功广播、活动错误详情透传；实现并确认通过。
4. 运行定向 Jest。

## Task 2：适配层与渲染层归档状态

**文件**

- 修改 `src/renderer/packages/ide/src/features/yuna/extensions/dshRuntime/dshWorkspaceHostAdapter.ts`
- 新增 `src/renderer/packages/ide/src/features/yuna/hooks/useSessionArchiveState.ts`
- 新增 `src/renderer/packages/ide/src/features/yuna/utils/sessionArchiveFilter.ts`
- 修改 `dshWorkspaceHostAdapter.test.ts`
- 新增 `sessionArchiveFilter.test.ts`

**接口**

```ts
export type SessionArchiveFilter = 'default' | 'show' | 'only';
export function parseSessionArchiveFilter(value: unknown): SessionArchiveFilter;
export function filterThreadRowsByArchive(rows: readonly ThreadInfo[], archivedIds: ReadonlySet<string>, filter: SessionArchiveFilter): ThreadInfo[];
export function useDshArchivedSessionIds(): ReadonlySet<string>;
```

- 适配层把 RPC 错误中的 `details` 原样保留到 `DshRemoteError.details`。
- `useDshArchivedSessionIds` 用 `useSyncExternalStore` 订阅既有工作区快照单例，不复制存储。
- 筛选纯函数保留原顺序；默认隐藏、显示归档并入原序列、仅归档只保留归档行。

**测试步骤**

1. 先写纯函数测试和适配层错误详情测试并确认失败。
2. 实现解析、筛选、订阅 Hook；确认新测试和已有 `dshWorkspaceHostAdapter.test.ts` 通过。

## Task 3：水位线纯逻辑与 Hook

**文件**

- 新增 `src/renderer/packages/ide/src/features/yuna/utils/sessionListWatermark.ts`
- 新增 `src/renderer/packages/ide/src/features/yuna/hooks/useSessionListWatermarks.ts`
- 新增 `src/renderer/packages/ide/src/features/yuna/utils/__tests__/sessionListWatermark.test.ts`
- 新增 `src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useSessionListWatermarks.test.tsx`

**接口**

```ts
export const SESSION_WATERMARK_BASE = 5;
export const SESSION_WATERMARK_AUTO_MAX = 50;
export function requiredSessionWatermark(rows: readonly ThreadInfo[], currentId: string | null, attentionIds: ReadonlySet<string>): number;
export function sliceSessionRowsByWatermark<T extends { id: string }>(rows: readonly T[], watermark: number): { rows: readonly T[]; hiddenCount: number };
export function nextSessionWatermark(watermark: number, hiddenCount: number): number;
export function useSessionListWatermarks(input: {
  groups: readonly { key: string; sessions: readonly ThreadInfo[]; collapsed?: boolean }[];
  currentId: string | null;
  attentionIds: ReadonlySet<string>;
  disabled?: boolean;
}): {
  visibleFor(key: string): readonly ThreadInfo[];
  hiddenCountFor(key: string): number;
  expandedFor(key: string): boolean;
  canToggle(key: string): boolean;
  toggle(key: string): void;
};
```

- 自动关注水位只升不降；折叠项目、卸载或收起时重置。
- 搜索禁用时不折叠且不展示按钮；恢复后重新按关注状态起算。
- 每次展开 5 条，剩余不超过 5 条时显示全部；全部显示后点击收起回到自动基线。

**测试步骤**

1. 先写纯函数测试覆盖默认 5、自动关注、上限 50、展开、收起、与筛选/分组的交互。
2. 写 Hook 测试覆盖项目独立性、折叠重置、搜索禁用、关注状态结束后水位不降。
3. 确认失败，再实现并通过。

## Task 4：归档动作控制器与提示/确认 UI

**文件**

- 新增 `src/renderer/packages/ide/src/features/yuna/hooks/useSessionArchiveActions.ts`
- 新增 `src/renderer/packages/ide/src/features/yuna/components/sessionArchive/SessionArchiveConfirmModal.tsx`
- 新增 `src/renderer/packages/ide/src/features/yuna/components/sessionArchive/SessionArchiveNotice.tsx`
- 新增对应 `__tests__`
- 修改 `src/renderer/packages/ide/src/features/yuna/i18n/messages.zh-CN.ts`、`messages.en.ts`

**接口**

```ts
useSessionArchiveActions(input: {
  shell: Window['yunaShell'];
  currentId: string | null;
  archivedIds: ReadonlySet<string>;
  titleOf(threadId: string): string;
  refresh: () => Promise<unknown>;
  onArchivedCurrent: (sessionId: string) => Promise<void>;
  onFilterShowArchived: () => void;
}): {
  busyIds: ReadonlySet<string>;
  archiveAllBusy: boolean;
  archive(thread: ThreadInfo): Promise<void>;
  unarchive(sessionId: string): Promise<void>;
  archiveAll(path: string): Promise<void>;
  confirmRequest: SessionArchiveConfirmRequest | null;
  confirmArchive(): Promise<void>;
  cancelConfirm(): void;
  notice: SessionArchiveNoticeState | null;
  dismissNotice(): void;
  undoArchive(notice: SessionArchiveNoticeState): Promise<void>;
  showArchivedFromNotice(): void;
};
```

- 第一次普通归档遇到 `workspace/session-active` 时打开确认框，不提示普通失败。
- 批量遇 `workspace/sessions-active` 仅提示数量，不打开单会话确认。
- 确认框提交期间禁用取消/确认，按钮显示进行中文案。
- 单条提示可撤销和显示归档；批量完成无撤销。
- 归档当前会话成功后调用 `onArchivedCurrent` 回到新建会话；失败保持当前界面。

**测试步骤**

1. 先写动作 Hook 测试：普通归档、活动拒绝、确认归档、取消、批量成功/拒绝、重复点击保护、当前会话回调、撤销。
2. 再补确认框与提示组件的显示与禁用测试；实现后确认通过。

## Task 5：两处入口与行组件

**文件**

- 修改 `AgentLeftSidebar.tsx`、`EditorChatRail.tsx`、`AgentSidebarThreadItem.tsx`、`ThreadItem.tsx`
- 修改 `ShellWorkspaceColumns.tsx`、`AppMainWorkspace.tsx`、`AppShellOverlays.tsx`
- 新增共享的归档筛选菜单/水位按钮组件
- 修改 `styles/index.css` 和受影响的侧栏/菜单测试

**实现**

- 在 `AppMainWorkspace` 订阅归档集和筛选状态，先按筛选得到基础会话，再计算两个入口的可见会话。
- Agent 分组数据新增 `earlierThreads` 替代“更早”的 `archivedThreads` 名称；保留 `todayThreads`。
- 每个项目将当前可见会话交给水位 Hook；条目末尾显示共享按钮“展开其余 N 个会话”/“收起”。
- 历史下拉使用同一套水位 Hook，对“今天 / 更早”分别从可见序列中过滤展示。
- 会话行替换删除确认逻辑为归档/取消归档按钮，带进行中禁用；归档行置灰、不可打开，隐藏置顶。
- 顶部会话 Tab 与前后导航始终排除归档会话。
- 项目标题区提供归档三态筛选菜单；项目菜单新增“归档所有会话”，并显示批量禁用态。
- 归档成功提示、确认框挂载到当前窗口容器，遵循主题令牌。
- 当前会话归档后创建新的空白会话以停留在新会话页；跨窗口发现当前会话被归档也执行同一处理。
- 配置当前会话归档快捷键 `Cmd/Ctrl+Shift+A`，避免覆盖已有输入/编辑器快捷键。
- “更早”英文改为 `Earlier`；旧备份检索文案改为“历史会话备份检索”。

**测试步骤**

1. 更新现有侧栏/菜单测试为新 props 与文案，增加水位按钮文案与计数测试、归档行行为测试、筛选空态测试。
2. 运行受影响测试，修复实现。

## Task 6：集中检查与实机验收

1. 依次运行新增/受影响 Jest、`pnpm run check:fast` 或定向 lint、typecheck、规则检查，全部串行。
2. 提交本次实现，创建隔离 worktree 并启动 `pnpm run start:debug:ide`，验证两处入口、明暗主题、归档筛选、运行中确认、当前会话归档、批量归档、撤销、跨窗口同步。
3. 如有问题，先补回归测试再修，重新验收。
4. 清理调试进程、端口、临时数据与 worktree，完成最终报告。
