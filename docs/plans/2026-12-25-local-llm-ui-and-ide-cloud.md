# 本地模型界面整改与 IDE 云端模型 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修正本地模型窗口五类布局与删除串跳问题，并把 OpenRouter 云端页替换为可勾选 IDE 内部模型、且可被六条对话链路调用的云端模型选择页。

**Architecture:** UI 改动沿用 `PageCanvas`、`PlinthCard` 和现有主题令牌，只调整组件结构与局部样式。云端由主进程 `IdeCloudModelService` 读取 IDE 设置、保存勾选并精确解析模型，渲染层通过新的云端状态/勾选接口消费；对话链路统一调用新的 IDE 云端运行时，不保留 OpenRouter 分派。

**Tech Stack:** React + TypeScript、styled-components、antd、Electron 主进程、Jest + Testing Library、Vercel AI SDK（IDE 现有 `createLanguageModel` / `generateText` / `streamText`）。

## Global Constraints

- 所有样式不得内联，不得硬编码颜色/字号，统一使用 `localLlmTheme` 与 `--void-*` 令牌。
- 每个新增或修改的函数、变量前写简洁中文注释，代码结束后换行；禁止注释溯源表述。
- 所有点击后执行异步操作的控件必须有 loading 或禁用态。
- 云端模型引用必须同时包含 `providerId` 与 `entryId`，禁止跨提供商/跨模型回退。
- 使用 Jest；核心逻辑先写失败测试，再写实现。
- 修改完成后按顺序串行执行改动文件 lint、typecheck、Jest，再做界面实机验收。

---

### Task 1: 云端模型共享契约与选择逻辑

**Files:**
- Modify: `src/shared/localLlm/cloud.ts`
- Test: `src/shared/localLlm/__tests__/cloud.test.ts`

**Interfaces:**
- Produces: `IDE_CLOUD_MODEL_PREFIX`、`IdeCloudModelKey`、`CloudState`、`CloudProviderGroup`、`CloudModelOption`、`encodeIdeCloudModelKey({ providerId, entryId })`、`decodeIdeCloudModelKey(key)`、`isCloudModelId(id)`、`selectIdeCloudModels(options, selected)`。
- `CloudModelOption` 字段：`key`、`providerId`、`entryId`、`displayName`、`requestName`、`selected`、`available`、`reason`。
- `CloudState` 字段：`rev`、`providers`、`selectedCount`、`enabledCount`、`availableCount`、`refreshedAt`。

- [ ] **Step 1: 写失败的契约测试**

```ts
const key = encodeIdeCloudModelKey({ providerId: 'prov/a', entryId: 'entry b' });
expect(key).toBe('ide-cloud/prov%2Fa/entry%20b');
expect(decodeIdeCloudModelKey(key)).toEqual({ providerId: 'prov/a', entryId: 'entry b' });
expect(decodeIdeCloudModelKey('openrouter/a/b')).toBeNull();
expect(isCloudModelId('ide-cloud/p/e')).toBe(true);
```

同时断言 `selectIdeCloudModels` 只让 `available === true` 的选项保留 `selected`，并保持顺序。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test --runInBand src/shared/localLlm/__tests__/cloud.test.ts`
Expected: 新导出缺失导致失败。

- [ ] **Step 3: 实现复合键与选项状态**

```ts
export const IDE_CLOUD_MODEL_PREFIX = 'ide-cloud/';
export interface IdeCloudModelKey { providerId: string; entryId: string }
export function encodeIdeCloudModelKey(ref: IdeCloudModelKey): string {
  return `${IDE_CLOUD_MODEL_PREFIX}${encodeURIComponent(ref.providerId)}/${encodeURIComponent(ref.entryId)}`;
}
```

解析必须校验前缀、恰好两段、空段和非空解码结果；旧 `openrouter/` 返回 `null`。删除 OpenRouter 价格、额度、训练授权、`allowApps` 等类型和格式化函数。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm test --runInBand src/shared/localLlm/__tests__/cloud.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/shared/localLlm/cloud.ts src/shared/localLlm/__tests__/cloud.test.ts
git commit -m "refactor(local-llm): 重构云端模型引用契约"
```

### Task 2: 主进程 IDE 模型服务、选择保存与精确解析

**Files:**
- Create: `src/main/utils/localLlm/ideCloudModelService.ts`
- Create: `src/main/utils/localLlm/ideCloudModelRuntime.ts`
- Modify: `src/main/utils/aiRuntime/ide/chat/ideChatService.ts`（增加精确解析导出）
- Test: `src/main/utils/localLlm/__tests__/ideCloudModelService.test.ts`
- Test: `src/main/utils/localLlm/__tests__/ideCloudModelRuntime.test.ts`

**Interfaces:**
- `IdeCloudModelService` 构造入参 `{ settings: IdeCloudSettingsPort; dir: string; resolve: IdeCloudResolvePort }`。
- `getState(): Promise<CloudState>`、`setSelected(keys: string[]): Promise<CloudState>`。
- `IdeCloudSettingsPort` 读取 `models.providers`、`models.entries`、`models.enabledIds`；`IdeCloudResolvePort` 返回 `{ ok, config?, error? }`。
- 运行时生产 `resolveIdeCloudModel(ref)`、`ideCloudChat({ modelId, messages, temperature, maxTokens, ... })`、`ideCloudChatStream(...)`。

- [ ] **Step 1: 写服务与精确解析的失败测试**

```ts
it('只有已启用且提供商 ID 匹配的模型可被勾选', async () => {
  const state = await service.getState();
  expect(state.providers[0].models[0].available).toBe(true);
  expect(state.providers[0].models[1].reason).toContain('IDE');
});
it('提供商 ID 与条目不一致时拒绝', async () => {
  await expect(resolveIdeCloudModel(badKey)).rejects.toThrow('提供商');
});
it('失效模型不会被静默替换为另一个模型', async () => {
  await expect(resolveIdeCloudModel(missingKey)).rejects.toThrow();
});
```

测试用临时目录写选择文件，断言原子保存、重启读取、勾选失效引用保留但 `selectedCount` 不计入不可用模型。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test --runInBand src/main/utils/localLlm/__tests__/ideCloudModelService.test.ts src/main/utils/localLlm/__tests__/ideCloudModelRuntime.test.ts`
Expected: 模块不存在。

- [ ] **Step 3: 实现服务**

从 IDE 设置根快照读取模型；`enabledIds` 用 `Set` 判定。按 `providerId` 分组，名称从 provider `displayName` 取，平台账户条目回退 `providerId`。用 `encodeIdeCloudModelKey` 生成 key。选择文件为 `ide-cloud-models.json`，结构 `{ version: 1, selected: string[] }`，通过临时文件加 rename 写入。

- [ ] **Step 4: 实现精确解析**

在 IDE 服务中导出只接受指定条目、先校验 `entry.providerId === providerId` 且条目在 `enabledIds` 中的解析函数，直接调用单条目解析，不走默认模型或凭据回退。运行时用其返回的 `config` 调 `createLanguageModel`，分别用 `generateText` 与 `streamText` 实现非流/流式适配。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm test --runInBand src/main/utils/localLlm/__tests__/ideCloudModelService.test.ts src/main/utils/localLlm/__tests__/ideCloudModelRuntime.test.ts`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add src/main/utils/localLlm/ideCloudModelService.ts src/main/utils/localLlm/ideCloudModelRuntime.ts src/main/utils/aiRuntime/ide/chat/ideChatService.ts src/main/utils/localLlm/__tests__/ideCloudModelService.test.ts src/main/utils/localLlm/__tests__/ideCloudModelRuntime.test.ts
git commit -m "feat(local-llm): 接入 IDE 云端模型精确运行时"
```

### Task 3: 替换六条云端调用链与 IPC 接口

**Files:**
- Modify: `src/main/utils/localLlm/codingChat.ts`、`writingRuns.ts`、`adventureRuns.ts`、`reToolChat.ts`、`localApiServer.ts`
- Modify: `src/main/utils/nodeServer/server/localLlm/handlers.ts`、`index.ts`、`src/main/utils/nodeServer/router/localLlm/index.ts`、`src/main/utils/nodeServer/consts/router.ts`、`src/shared/localLlm/contracts.ts`
- Modify: `src/renderer/packages/ide/src/features/localLlm/apis/localLlmApi.ts`
- Delete: `src/main/utils/localLlm/openRouterRuntime.ts`、`src/main/utils/localLlm/openRouterService.ts` 及其专属测试
- Test: `src/main/utils/localLlm/__tests__/codingChat.test.ts`、`localApiServer.test.ts`、`src/shared/localLlm/__tests__/contracts.test.ts`

**Interfaces:**
- 路由保留 `cloudState`；删除 `cloudSetKey`、`cloudCheckKey`、`cloudCatalog`、`cloudAddModel`、`cloudUpdateModel`、`cloudRemoveModel`、`cloudSetOptions`、`cloudChat`，新增 `cloudSetSelection`（入参 `{ selected: string[] }`）。
- `LocalApiCloudAdapter` 改为接收复合 key 的 IDE 模型适配；`listModels` 只返回已勾选且可用的 key。

- [ ] **Step 1: 更新调用链回归测试**

```ts
// codingChat.test.ts
expect(resolveIdeCloudModel).toHaveBeenCalledWith('ide-cloud/prov/entry');
expect(chat).toHaveBeenCalledWith(expect.objectContaining({
  modelId: 'ide-cloud/prov/entry',
  messages: expect.any(Array),
}));
```

开发者 API 测试覆盖 `/v1/models` 只列已选可用模型，并覆盖非流式与 SSE 两条调用都走 IDE 运行时。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test --runInBand src/main/utils/localLlm/__tests__/codingChat.test.ts src/main/utils/localLlm/__tests__/localApiServer.test.ts`
Expected: 旧 OpenRouter 期望与新契约不符。

- [ ] **Step 3: 替换实现并删除旧入口**

四个本地模式用 `ideCloudChat` 代替 `getOpenRouterRuntime(...).chat`；本地 API 服务器用 `ideCloudChat` / `ideCloudChatStream` 适配器。handler 只保留 `cloudState` 与 `cloudSetSelection`，并检查 `{ selected: string[] }`。更新 IPC 枚举与客户端 API，删除旧接口和旧文件引用。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm test --runInBand src/main/utils/localLlm/__tests__/codingChat.test.ts src/main/utils/localLlm/__tests__/localApiServer.test.ts src/shared/localLlm/__tests__/contracts.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/main/utils/localLlm src/main/utils/nodeServer src/renderer/packages/ide/src/features/localLlm/apis/localLlmApi.ts
git commit -m "refactor(local-llm): 将云端调用链切换为 IDE 模型"
```

### Task 4: 云端模型卡片页

**Files:**
- Replace: `src/renderer/packages/ide/src/features/localLlm/components/cloud/OpenRouterWorkspace.tsx`
- Replace: `src/renderer/packages/ide/src/features/localLlm/components/cloud/openRouterWorkspaceStyled.ts`
- Modify: `src/renderer/packages/ide/src/features/localLlm/content/LocalLlmContent.tsx`
- Test: `src/renderer/packages/ide/src/features/localLlm/__tests__/CloudModelsWorkspace.test.tsx`

**Interfaces:**
- 页面只调用 `localLlmApi.cloudState()` 与 `localLlmApi.cloudSetSelection(selected)`。
- 页面按 `state.providers` 渲染提供商卡片；每行 `checkbox` 的禁用条件是 `!option.available`。

- [ ] **Step 1: 写失败的页面测试**

```tsx
expect(await screen.findByRole('heading', { name: '云端' })).toBeInTheDocument();
expect(screen.getByRole('checkbox', { name: /模型甲/ })).toBeEnabled();
expect(screen.getByRole('checkbox', { name: /未启用模型/ })).toBeDisabled();
fireEvent.click(screen.getByRole('checkbox', { name: /模型甲/ }));
await waitFor(() => expect(localLlmApi.cloudSetSelection).toHaveBeenCalledWith(['ide-cloud/p/m1']));
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test --runInBand src/renderer/packages/ide/src/features/localLlm/__tests__/CloudModelsWorkspace.test.tsx`
Expected: 旧页面没有新标题、选择框和状态接口调用。

- [ ] **Step 3: 实现卡片页**

使用 `PageCanvas` + `PageHeader` + `PlinthCard` 构建页头、摘要卡、使用范围卡与提供商选择卡。所有颜色来自 `localLlmTheme`，不写内联样式。保存时禁用全部选择项；失败展示原因并恢复原选择。删除旧组件名与文件中的 OpenRouter 文案，`LocalLlmContent` 改用新组件名。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm test --runInBand src/renderer/packages/ide/src/features/localLlm/__tests__/CloudModelsWorkspace.test.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/renderer/packages/ide/src/features/localLlm/components/cloud src/renderer/packages/ide/src/features/localLlm/content/LocalLlmContent.tsx src/renderer/packages/ide/src/features/localLlm/__tests__/CloudModelsWorkspace.test.tsx
git commit -m "feat(local-llm): 重做云端页为 IDE 模型选择卡片"
```

### Task 5: 编码、写作、数据集/基准、开发者、文档与语音入口整改

**Files:**
- Modify: `src/renderer/packages/ide/src/features/localLlm/components/coding/CodingWorkspace.tsx`、`codingWorkspaceStyled.ts`
- Modify: `src/renderer/packages/ide/src/features/localLlm/components/writing/WritingProjectList.tsx`
- Modify: `src/renderer/packages/ide/src/features/localLlm/components/dataset/DatasetWorkspace.tsx`、`DatasetNewRun.tsx`、`DatasetRunView.tsx`、`datasetWorkspaceStyled.ts`
- Modify: `src/renderer/packages/ide/src/features/localLlm/components/wbench/WbenchWorkspace.tsx`、`WbenchNewRun.tsx`、`WbenchRunView.tsx`、`wbenchWorkspaceStyled.ts`
- Modify: `src/renderer/packages/ide/src/features/localLlm/components/developer/DeveloperWorkspace.tsx`、`DeveloperSettingsCard.tsx`、`developerWorkspaceStyled.ts`
- Modify: `src/renderer/packages/ide/src/features/localLlm/components/rag/RagWorkspace.tsx`、`ragWorkspaceStyled.ts`
- Modify: `src/renderer/packages/ide/src/features/localLlm/components/plinth/RailNav.tsx`、`components/studio/SettingsWorkspace.tsx`
- Test: `src/renderer/packages/ide/src/features/localLlm/__tests__/WritingProjectList.test.tsx`、`src/renderer/packages/ide/src/features/localLlm/__tests__/LocalLlmContent.test.tsx`

**Interfaces:**
- 编码工具条：`ComposerColumn` 改为外层纵向，textarea 单独一行，底部 `ComposerFooter` 左侧工具、右侧发送。
- 项目卡：`ProjectOpenArea` 承担 `role="button"` 与点击/键盘打开，删除按钮与它同级放在 `ProjectActions`。
- 开发者 Switch 字段统一渲染成横向设置行，标签和说明在左，Switch 在右。

- [ ] **Step 1: 写项目删除串跳与语音入口失败的测试**

```tsx
fireEvent.click(screen.getByRole('button', { name: /删除项目 项目甲/ }));
fireEvent.click(await screen.findByRole('button', { name: '取消' }));
await waitFor(() => expect(state.openProject).not.toHaveBeenCalled());
fireEvent.click(screen.getByRole('button', { name: /删除项目 项目甲/ }));
fireEvent.click(await screen.findByRole('button', { name: '移入回收站' }));
expect(state.openProject).not.toHaveBeenCalled();
expect(state.deleteProject).toHaveBeenCalledWith('p1');
```

`LocalLlmContent.test.tsx` 断言导航中没有「语音」，设置中也没有语音卡片入口；其他模式切换仍可用。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test --runInBand src/renderer/packages/ide/src/features/localLlm/__tests__/WritingProjectList.test.tsx src/renderer/packages/ide/src/features/localLlm/__tests__/LocalLlmContent.test.tsx`
Expected: 项目卡点击仍冒泡打开项目；语音入口仍存在。

- [ ] **Step 3: 实现六项界面改动**

编码输入框铺满，工具条左对齐、发送 `margin-left: auto`；写作标题输入独占行，删除按钮移出打开区域；数据集/基准改用 `PlinthCard` 分段并用 16px 卡片间距、12px 字段间距；开发者 Switch 使用横向设置行；文档改为 `CardGrid $template="minmax(0, 1.35fr) minmax(360px, 1fr)"` 加全宽检索卡；侧栏与设置页移除语音入口但保留组件与后端路由。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm test --runInBand src/renderer/packages/ide/src/features/localLlm/__tests__/WritingProjectList.test.tsx src/renderer/packages/ide/src/features/localLlm/__tests__/LocalLlmContent.test.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/renderer/packages/ide/src/features/localLlm
git commit -m "fix(local-llm): 修正页面间距、输入区布局与删除串跳"
```

### Task 6: 集中验证与实机验收

**Files:**
- Modify: `docs/local-llm/real-machine-test-log.md`（记录本轮界面验收）

- [ ] **Step 1: 串行执行改动文件检查**

Run: `pnpm run lint:changed`
Expected: PASS。
Run: `pnpm run typecheck:changed`
Expected: PASS。
Run: `pnpm test --runInBand` 加本轮相关测试文件
Expected: PASS。

- [ ] **Step 2: 启动隔离的本地模型调试窗口**

使用独立调试目录与端口，先确认端口和旧进程空闲。验收路径：编码（宽/窄窗口、发送/附件/快捷键）、写作项目（新建行、取消删除、确认删除、确认后项目仍在回收站）、数据集新建、基准新建、开发者开关、文档空态与检索、云端页（加载、不可用禁用、勾选保存、刷新后保持）。检查明暗两套主题没有空白块、重叠、重复标题或字段粘连。

- [ ] **Step 3: 清理调试进程并记录结果**

停止本轮启动的 Electron/Node 进程并确认端口释放；把操作路径、截图或文本状态和异常记录写入验收日志。

- [ ] **Step 4: Commit**

```bash
git add docs/local-llm/real-machine-test-log.md
git commit -m "docs(local-llm): 记录本轮界面验收结果"
```
