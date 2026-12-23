# 模型提供商导入导出、复制与模型前沿修复实施计划

> **给执行者：** 先读 `docs/model-provider-transfer/design.md`。按任务顺序执行，每个任务完成后运行该任务列出的测试；最后一并运行门禁。步骤使用 `- [ ]` 跟踪。

**目标：** 为 IDE 模型页增加全量导入导出、逐项导入预览、提供商复制，并让模型前沿使用内置真实评分绘制散点、修复间距。

**架构：** 渲染层纯函数负责备份格式、校验、冲突计算与批量应用；现有设置回调负责落盘。构建期生成的精简评分索引由纯函数在模块初始化时建成 Map，React 组件只用 `useMemo` 取分并计算坐标。全部样式走 `features/yuna/styles/index.css` 的 `--void-*` 令牌。

**技术栈：** React + TypeScript、styled-components 风格 CSS 类、antd/现有设置 Overlay、axios（nodeServer POST）、Jest、Vite。

## 全局约束

- 禁止 `any`、内联样式、硬编码视觉值；颜色/字号/间距只用 `--void-*` 令牌。
- 中文简洁注释放在每个函数/变量前；不得在源码或界面出现参考项目名称与溯源表述。
- 每个函数入参超过 3 个时改为对象入参；React 回调与派生数据使用 `useCallback` / `useMemo`。
- 点击类异步动作在请求期间 loading 或禁用，防重复提交。
- 核心 `utils/` 逻辑必须配套 Jest 测试；完成 UI 改动后实机核对明暗主题。
- 只修改下列文件；不要携带工作区已有的无关改动。不要改依赖或 lock 文件。

## 文件地图

| 文件 | 责任 |
| --- | --- |
| `src/renderer/packages/ide/src/features/yuna/utils/modelProviderBackupFormat.ts` | 备份类型、导出构造、JSON 校验 |
| `.../utils/modelProviderBackupApply.ts` | 具体条目归一化、导入预览、动作应用、复制草稿 |
| `.../utils/__tests__/modelProviderBackupFormat.test.ts` | 格式与校验测试 |
| `.../utils/__tests__/modelProviderBackupApply.test.ts` | 预览、应用、复制测试 |
| `.../generated/modelScoreCatalog.json` | 构建期评分快照 |
| `scripts/generate-model-score-catalog.mjs` | 从指定目录文件生成精简评分快照 |
| `.../utils/modelScoreCatalog.ts` | 归一化、稳定聚合、O(1) 查询 |
| `.../utils/__tests__/modelScoreCatalog.test.ts` | 匹配、歧义、汇总测试 |
| `.../utils/modelFrontier.ts` | 有分/未匹配划分、坐标与刻度 |
| `.../utils/__tests__/modelFrontier.test.ts` | 前沿视图与坐标测试 |
| `.../components/settings/models/useModelProviderTransfer.ts` | 导入导出弹窗状态、文件读写、应用 |
| `.../components/settings/models/ModelProviderExportDialog.tsx` | 导出选项与凭据警告 |
| `.../components/settings/models/ModelProviderImportDialog.tsx` | 校验错误、预览与动作选择 |
| `.../components/settings/models/ModelProviderCopyDrawer.tsx` | 复制草稿编辑与保存 |
| `.../components/settings/models/ModelsToolbar.tsx` | 导入/导出入口 |
| `.../components/settings/models/ModelsProviderSummary.tsx` / `ModelsProviderCard.tsx` / `ModelsProviderList.tsx` / `ModelsPanelContent.tsx` | 复制入口透传与面板组装 |
| `.../components/settings/models/useProviderEditActions.ts` | 保存复制草稿、应用导入结果 |
| `.../components/settings/SettingsModelsFrontierPanel.tsx` / `ModelsFrontierScatter.tsx` | 评分渲染与 SVG 散点 |
| `.../i18n/messages.zh-CN.ts` / `messages.en.ts` | 中英文文案 |
| `.../styles/index.css` | 前沿间距、图表、导入预览、复制抽屉样式 |

## Task 1：备份格式、校验与纯函数

**文件：** 创建 `modelProviderBackupFormat.ts`、`modelProviderBackupApply.ts` 及两份测试。

**接口：**

```ts
export const MODEL_PROVIDER_BACKUP_FORMAT = 'yuna.model-providers';
export const MODEL_PROVIDER_BACKUP_VERSION = 1;
export type ModelProviderBackupSource = 'local' | 'platform';
export type ModelProviderImportAction = 'copy' | 'overwrite' | 'skip';

export interface ModelProviderBackupModel {
  displayName: string; requestName: string;
  maxOutputTokens?: number; contextWindowTokens?: number;
  temperatureMode?: UserModelTemperatureMode; temperature?: number; supportsVision?: boolean;
}
export interface ModelProviderBackupEntry {
  source: ModelProviderBackupSource; sourceId: string;
  provider: Pick<UserLlmProvider, 'displayName'|'paradigm'|'baseURL'|'apiKey'|'providerIdentity'|'proxy'|'codexAuth'|'oauthAuth'>;
  models: ModelProviderBackupModel[]; policy?: ProviderPolicySetting;
}
export interface ModelProviderBackupFileV1 {
  format: typeof MODEL_PROVIDER_BACKUP_FORMAT; version: 1;
  exportedAt: string; includesCredentials: boolean; providers: ModelProviderBackupEntry[];
}
export interface ModelProviderBackupContext {
  localProviders: UserLlmProvider[]; localModels: UserModelEntry[]; localPolicies?: ProviderPoliciesSettings;
  platformProviders: UserLlmProvider[]; platformModels: UserModelEntry[];
  platformIdentityOverrides?: Record<string, ProviderIdentitySettings>;
  platformProxyOverrides?: Record<string, ProviderProxyOverride>;
  platformPolicies?: ProviderPoliciesSettings;
}
export function createModelProviderBackup(context: ModelProviderBackupContext, options: { includesCredentials: boolean; exportedAt: string }): ModelProviderBackupFileV1;
export function parseModelProviderBackup(raw: unknown): { ok: true; backup: ModelProviderBackupFileV1 } | { ok: false; error: string };
export function createModelProviderBackupJson(backup: ModelProviderBackupFileV1): string;
```

**实现要点：**

- 导出平台项时把 `platformIdentityOverrides[ocp-*]` / `platformProxyOverrides[ocp-*]` 合并进条目的 `provider.providerIdentity` / `provider.proxy`；策略用 `ocp-` 之后账户 id 查 `platformPolicies`，本地用 provider.id 查 `localPolicies`。
- `includesCredentials=false` 时完全省略 `apiKey`、`codexAuth`、`oauthAuth`；平台来源始终省略凭据。`includesCredentials=true` 时只对本地来源写凭据。
- 校验：对象形状、`format`、`version===1`、数组上限（1000 提供商 / 每条 10000 模型）、字符串上限（名称 500、baseURL 4096、请求名/展示名 500、密钥 32768）、协议枚举、有限数值、布尔值、唯一 `sourceId`；拒绝 `__proto__` 等路径；未知额外字段丢弃后重建规范化对象；失败返回可读错误，不返回半成品。
- 每条 `models` 在导出时只保存 `UserModelEntry` 的持久化字段，不保存模型 id / providerId。

**测试（先写，确认失败再实现）：**

```ts
it('默认导出不包含密钥，平台来源不带凭据', () => {
  const result = createModelProviderBackup(ctx(), { includesCredentials: false, exportedAt: '2026-12-23T00:00:00.000Z' });
  expect(result.includesCredentials).toBe(false);
  expect(JSON.stringify(result)).not.toContain('sk-local');
  expect(result.providers.map(p => p.source)).toEqual(['local', 'platform']);
});
it('显式包含凭据时只写本地凭据，且校验后保留', () => {
  const result = parseModelProviderBackup(JSON.parse(createModelProviderBackupJson(createModelProviderBackup(ctx(), { includesCredentials: true, exportedAt: '2026-12-23T00:00:00.000Z' }))));
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.backup.providers.find(p => p.source === 'local')?.provider.apiKey).toBe('sk-local');
});
it.each([[null, '文件内容无效'], [{ format: 'x', version: 1 }, 'format'], [{ format: MODEL_PROVIDER_BACKUP_FORMAT, version: 2 }, 'version']])('拒绝非法输入 %#', (raw, fragment) => {
  const parsed = parseModelProviderBackup(raw as unknown);
  expect(parsed.ok).toBe(false);
  if (!parsed.ok) expect(parsed.error).toContain(fragment);
});
```

再覆盖：重复 sourceId、超限数组/字符串、非有限数字、非法协议、布尔类型、移除未知字段、空提供商/空模型合法、`createModelProviderBackupJson` 可往返。

**执行：** 新建测试 → 运行 `pnpm exec jest <测试路径> --runInBand` 确认断言失败 → 实现 → 再运行至通过。不要在这一步跑全量门禁。

## Task 2：导入预览、应用与复制草稿

**文件：** `.../utils/modelProviderBackupApply.ts`、`.../utils/__tests__/modelProviderBackupApply.test.ts`。

**接口：**

```ts
export interface ModelProviderImportContext {
  localProviders: UserLlmProvider[]; localEntries: UserModelEntry[];
  defaultModel: string; policies: ProviderPoliciesSettings; idFactory?: () => string;
}
export interface ModelProviderImportPreviewItem {
  sourceId: string; providerName: string; source: ModelProviderBackupSource;
  modelCount: number; hasCredentials: boolean; requiresCredentials: boolean;
  conflict: boolean; canOverwrite: boolean; removedModelCount: number; clearsDefaultModel: boolean;
  defaultAction: 'copy' | 'skip';
}
export interface ModelProviderImportResult {
  providers: UserLlmProvider[]; entries: UserModelEntry[];
  policies: ProviderPoliciesSettings; defaultModel: string;
  addedCount: number; overwrittenCount: number; skippedCount: number;
  credentialsNeededCount: number; hasChanges: boolean;
}
export function createModelProviderImportPreview(backup: ModelProviderBackupFileV1, context: ModelProviderImportContext): ModelProviderImportPreviewItem[];
export function applyModelProviderImport(backup: ModelProviderBackupFileV1, actions: Readonly<Record<string, ModelProviderImportAction>>, context: ModelProviderImportContext): ModelProviderImportResult;
export interface ModelProviderCopySource { provider: UserLlmProvider; models: UserModelEntry[]; policy?: ProviderPolicySetting; source: ModelProviderBackupSource; }
export interface ModelProviderCopyDraft { provider: UserLlmProvider; models: UserModelEntry[]; policy?: ProviderPolicySetting; credentialsMissing: boolean; }
export function createModelProviderCopyDraft(source: ModelProviderCopySource, idFactory?: () => string): ModelProviderCopyDraft;
```

**实现要点：**

- 冲突仅指 `localProviders.some(p => p.id === entry.sourceId)`；`canOverwrite = conflict && !entry.sourceId.startsWith('ocp-')`。默认动作冲突为 `skip`，无冲突为 `copy`。
- `applyModelProviderImport` 先按默认动作补全缺失选择，再逐项处理。`copy` 生成新提供商 id 和模型 id；`overwrite` 只替换本地同 id 提供商及其全部模型，保留该 id，生成新模型 id； `skip` 不动。
- 平台来源无论动作都用名称/协议/baseURL/模型/身份/代理/策略转成没有凭据的本地项；本地来源若无凭据也照常。`requiresCredentials` 是本地来源但没有 apiKey 且没有 codexAuth/oauthAuth，或平台来源。
- 覆盖时若 `defaultModel` 属于被替换提供商的旧模型，则清空；新增不改变默认模型。生成 id 时必须避开本地现有提供商/模型 id 与本次已生成 id。`idFactory` 缺省用 `crypto.randomUUID()` 加前缀。
- 覆盖策略仅在该条目有 `policy` 时设置新本地 id 键，无 policy 时删除旧键；新增有 policy 则写入新 id 键。空对象策略保持原引用或新对象均可，测试以相等为准。
- 复制草稿：`source === 'platform'` 去掉所有凭据并 `credentialsMissing=true`；本地保留凭据且 `credentialsMissing=false`；新 id、新模型 id；移除 `migratedToAccountId`。默认名称由组件层加“副本”后缀，纯函数不翻译文案。

**测试：**

```ts
it('无冲突默认 copy，冲突默认 skip 且平台不可覆盖', () => { /* 断言 preview 的 defaultAction / conflict / canOverwrite / removedModelCount */ });
it('覆盖整体替换提供商和模型，清空被移除的默认模型并继承策略', () => { /* 断言结果长度、id、defaultModel、hasChanges */ });
it('应用全部 skip 时结果等于输入且 hasChanges=false', () => { /* 断言 */ });
it('同一输入重复应用生成不同新 id 且不产生碰撞', () => { /* 递增 idFactory */ });
it('平台来源复制转为无凭据本地草稿，本地来源复制保留凭据', () => { /* 断言 */ });
```

再覆盖：仅加入副本、新增策略、覆盖删除旧策略、缺失引用的默认模型不清空、平台策略按账户 id 取、模型字段完整保留。

## Task 3：评分快照与解析器

**文件：** 创建 `scripts/generate-model-score-catalog.mjs`、`.../generated/modelScoreCatalog.json`、`.../utils/modelScoreCatalog.ts`、`.../utils/__tests__/modelScoreCatalog.test.ts`。

**快照形状：**

```ts
export interface ModelScoreSnapshotV1 {
  version: 1; generatedAt: string;
  entries: Array<{ model: string; aliases: string[]; intelligence: number; speed: number }>;
  ambiguous: string[];
}
```

**实现要点：**

- 脚本参数为 `node scripts/generate-model-score-catalog.mjs <源 models.json> <输出 JSON>`；在临时脚本里解码打包节点，挑出同时有有限 `int`、`tps>0` 的行；对规范化 ID 与别名聚合：intelligence 取出现次数最多的值、speed 取中位数（中位数保留一位小数）。同一 canonical key 下无法归为同一模型的冲突评分写进 `ambiguous`，运行时返回无分。
- 规范化函数（生成器与运行时同规则）：trim → 小写 → 把 `.` `:` 折叠为 `-`；去掉 `hf:`、`TEE/` 等包装前缀与最后一段 `/` 命名空间；去掉 `:free`、`:batch`、`:thinking`、`-tee`、`-maas` 等路由/推理包装尾；保留 `flash/pro/lite` 等真实家族与版本；日期快照（`-YYYYMMDD`、`-YYYY-MM-DD`、`-MMDD`）不反向生成裸名候选。
- 运行时导出 `resolveModelScore(input: { requestName: string; displayName?: string; index?: ModelScoreIndex }): { intelligence: number; speed: number } | undefined` 与 `createModelScoreIndex(snapshot)`。先用 `requestName`，查不到才用 `displayName`。
- 索引在模块初始化时建立一次 `Map<string, ...>`；不得在 `resolveModelScore` 内扫描整个 entries。别名在构建时展开并去重。未带日期的裸名只有在唯一个评分快照时才能继承；其他情况或 ambiguity 命中返回 `undefined`。
- 生成的 JSON 不写入参考项目名称或完整目录信息，只含 `generatedAt`、entries、ambiguous。

**测试：**

```ts
it('请求名优先于展示名，且别名能命中', () => { /* deepseek/deepseek-v4.1-flash 或夹具映射 */ });
it('目录未收录的 e2e-mock / hy4-flash 返回 undefined', () => { /* 实际快照 */ });
it('多个供应商评分聚合为确定性结果', () => { /* createModelScoreIndex 夹具 */ });
it('日期快照歧义不误配裸名', () => { /* 构造两个快照，断言裸名 undefined、精确名命中 */ });
it('展示名兜底只在请求名无分时生效', () => { /* 夹具 */ });
```

**执行：** 先写运行时测试与夹具（索引注入），再实现解析器和生成脚本，最后运行脚本产出快照并跑测试。

## Task 4：模型前沿纯函数与散点组件

**文件：** 修改 `.../utils/modelFrontier.ts`、`.../utils/__tests__/modelFrontier.test.ts`；新增 `.../components/settings/ModelsFrontierScatter.tsx`；修改 `SettingsModelsFrontierPanel.tsx`。

**接口：**

```ts
export interface ModelFrontierPoint extends FrontierModelInput {
  intelligence: number; speed: number;
  x: number; y: number; labelX: number; labelY: number;
}
export interface ModelFrontierView {
  points: readonly ModelFrontierPoint[];
  unscored: readonly FrontierModelInput[];
  xTicks: readonly number[];
  yTicks: readonly number[];
  plot: { left: number; top: number; width: number; height: number };
}
export interface FrontierLayout { width: number; height: number; padding: { left: number; right: number; top: number; bottom: number }; }
export function buildModelFrontier(models: readonly FrontierModelInput[], layout?: FrontierLayout): ModelFrontierView;
```

**实现要点：**

- 双评分且有限、speed>0 的模型进入 `points`，按 intelligence 降序；其余进入 `unscored`（名称排序）。空列表两者皆空。不再以“全部有分”为绘图前提。
- 坐标与刻度均在纯函数计算：y 轴 intelligence 范围逐次取整到 5，x 轴 speed 取“漂亮”刻度（1/2/5×10^n）；刻度跨度不能为 0（单点/同值时给安全范围）。计算使用固定 viewBox 尺寸（例如 720×300），组件用响应式 `viewBox` 缩放。
- `ModelsFrontierScatter` 接收 `view` 与翻译函数；`<svg role="img" aria-label=...>`，每个点可聚焦（`tabIndex={0}`）并用 `<title>` 及 `aria-label` 读出“名称/intelligence/speed/供应商”，标签避免超出绘图区；全部视觉值走 CSS 类和 `fill`/`stroke` 的 `currentColor` 或 CSS class，不内联样式。
- 面板：用 `useMemo` 将模型条目的 requestName/displayName 交给 `resolveModelScore`，再 `buildModelFrontier`；不再显示“整块降级”状态。`points.length>0` 渲染散点，同时展示未匹配列表；`points.length===0` 只显示未匹配/空态说明。模型 id 作为 key。
- 散点图配一个仅视觉隐藏的语义 `<ul>`（每项含模型名、供应商、intelligence、speed），作为图表的等价可访问数据；未匹配模型使用页面可见列表，不将已画入散点的模型再重复做成可见表格。

**测试：** 改现有 `modelFrontier.test.ts`：全有分/部分有分/全无分/空列表；单点/同值/极值不出 NaN 且坐标在绘图区内；排序稳定；刻度递增并覆盖数据；speed<=0 视为无分。保留原缺少评分不伪造散点含义。

## Task 5：导入导出编排与 UI

**文件：** 新增 `useModelProviderTransfer.ts`、`ModelProviderExportDialog.tsx`、`ModelProviderImportDialog.tsx`、`ModelProviderCopyDrawer.tsx`；修改 `ModelsToolbar.tsx`、`ModelsProviderSummary.tsx`、`ModelsProviderCard.tsx`、`ModelsProviderList.tsx`、`ModelsPanelContent.tsx`。

**接口：**

```ts
export interface UseModelProviderTransferOptions {
  localProviders: UserLlmProvider[]; localModels: UserModelEntry[];
  platformProviders: UserLlmProvider[]; platformModels: UserModelEntry[];
  platformIdentityOverrides?: Record<string, ProviderIdentitySettings>;
  platformProxyOverrides?: Record<string, ProviderProxyOverride>;
  policies: ProviderPoliciesSettings;
  defaultModel: string;
  onChangeModelProviders: (providers: UserLlmProvider[]) => void;
  onChangeModelEntries: (entries: UserModelEntry[]) => void;
  onChangeProviderPolicies?: (next: ProviderPoliciesSettings) => void;
  onPickDefaultModel: (id: string) => void;
  showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
}
export interface UseModelProviderTransferResult {
  openExport: () => void; exporting: boolean;
  exportOptions: { open: boolean; includesCredentials: boolean; setIncludesCredentials: (next: boolean) => void; confirm: () => Promise<void>; close: () => void };
  importing: boolean; importError: string | null; importPreview: ModelProviderImportPreviewItem[] | null;
  importSelections: Record<string, ModelProviderImportAction>; setImportSelection: (sourceId: string, action: ModelProviderImportAction) => void;
  startImport: () => Promise<void>; confirmImport: () => Promise<void>; closeImport: () => void;
  startCopy: (provider: UserLlmProvider) => void;
  copyDraft: ModelProviderCopyDraft | null; closeCopy: () => void; saveCopy: (draft: ModelProviderCopyDraft) => void;
}
```

**文件读写：** 用 `axiosInstance.post('/file/select', { filters: [{ name: 'JSON', extensions: ['json'] }], multiSelections: false })` 取 `data.filePaths[0]`；用 `/notepad/read-file` 取 `data.content`；导出用 `/file/saveAs` 发送 `{ content, defaultFileName, filters }`，从 `data.success/savedPath` 判断取消或失败。所有调用有 loading；取消静默。文件内容不进日志。

**UI 要点：**

- 工具栏导入/导出按钮用 `title` + `aria-label` + 内联 SVG 图标，并接弹窗/hook；现有搜索、OAuth、新增按钮不变。
- 导出弹窗：用 `SettingsOverlayModal`（自带窗口根挂载与 Esc 栈），提供“包含凭据”复选框、明文警告、取消/导出（导出期间 loading）。
- 导入弹窗：用 `SettingsOverlayModal`；错误态展示具体原因与“重新选择”；预览行显示来源/名称/模型数/凭据状态/冲突，按行给动作 Select 或分段按钮；覆盖时显示移除模型数与默认模型影响；底部“应用”按钮 loading。列表不超过面板高度，更大内容滚动。
- 复制入口放在卡片折叠头右侧，用不嵌套按钮的布局；点击调用 `onCopyProvider(provider)`，由面板层转成 `ModelProviderCopySource`（注入平台覆盖层与策略）后调用 hook。复制抽屉用 `SettingsOverlayDrawer`；内容使用本地 state 和现有 `ModelsProviderConfigFields` 字段组件（通过回调更新草稿），展示模型数量与“凭据需补充”提示；底部保存/取消按钮。保存只调用一次 `saveCopy`，复制逻辑仍走纯函数。
- 拆出的组件各自不超过约 250 行；`ModelsPanelContent.tsx` 控制在 250 行以内，只做状态透传。

## Task 6：编辑动作、i18n、样式与集成收口

**文件：** 修改 `useProviderEditActions.ts`、两份 i18n 文案、`styles/index.css`；按需拆新 CSS 附加块。

**实现要点：**

- `useProviderEditActions` 新增 `saveProviderCopy(draft)`：追加 provider，模型过滤掉任何同 id 后追加，policy 按新 id 写入 `onChangeProviderPolicies`（有回调时）；以及 `applyProviderImportResult(result)`：覆盖写回 providers/entries/policies 与默认模型（仅当有变化）。异步调用方从 hook 拿当前 props 重建 context，应用前现场计算，避免 stale state。
- i18n 使用新增 `settings.providerTransfer.*` / `settings.providerCopy.*` / `settings.frontier.*` 键，中英文同步；所有错误/警告/结果提示走翻译函数。
- CSS：模型前沿专属类 `margin-top` 18px（现有提供商分组间距）；新增散点图、轴、点、提示、缺失列表行、导入预览行、复制抽屉 footer 等类；颜色/字号/间距仅用 `--void-*` 令牌。检查其他设置页不受影响。

## Task 7：验证与交付

- 串行运行：改动文件 `pnpm run lint:changed` → `pnpm run typecheck:changed` → 相关 Jest（`modelProviderBackup*`、`modelScoreCatalog`、`modelFrontier`） → `pnpm run rules:check`。
- 在实机（按 `AGENTS.md` 用 `pnpm run start:debug:ide`；若启动长时调试需先隔离 worktree）走真实页面：导出不含/含凭据、导入非法/合法文件、逐项覆盖/新增/跳过、复制本地/平台并取消/保存、已有导入后刷新与重开、主题切换、散点/无分列表/间距。
- 复核改动仅涉及本计划文件与预期集成点，清理临时脚本与无用进程；向用户报告验证命令与实机结论。
