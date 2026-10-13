# 知识库模块待修复任务清单

> **文档定位**：汇总知识库（KnowledgeBase）模块已确认的 6 项待修复问题，包含现象、根因定位、修复方案与验收判据。
>
> **当前状态**：**已实施** —— 6 项修复均已完成（后端 TDD + 前端联动），变更归档见 `openspec/changes/knowledge-base-fix/`，实施差异见文末「实施记录」。
>
> **适用范围**：`vite` 分支；前端页面位于 `src/renderer/packages/ide/src/features`，后端位于 `src/main/utils/nodeServer/server/ai/knowledge` 与 `src/main/utils/ai/tools/repository`。

---

## 一、任务总览

| 编号 | 问题摘要 | 级别 | 修复方向 | 状态 |
| --- | --- | --- | --- | --- |
| KB-1 | 新建知识库后不会自动扫描目录导入文件 | P2 | 创建后自动首扫 | 已实施 |
| KB-2 | 拖拽文件只填文件名，不读取内容 | P2 | 走真实文件通道 | 已实施 |
| KB-3 | 添加知识项后预览为空（只有标题） | **P0** | 统一路径解析 + 索引失败不再静默 | 已实施 |
| KB-4 | 删除知识项后界面像"没删掉" | P1 | 乐观更新 + 终态刷新 | 已实施 |
| KB-5 | 知识项操作后列表不自动刷新 | **P0** | 外部刷新触发闭环 | 已实施 |
| KB-6 | 重新索引无目录扫描、无过程反馈 | P2 | 追加目录扫描 + 进度可见化 | 已实施 |

**统一去重规则**：目录扫描导入时，**以文件名作为去重标准**（已确认）。

---

## 二、逐条任务

### KB-1 新建知识库后不自动扫描目录

**现象**：用户新建知识库并选定 `rootPath` 后，目录下的 `.md / .txt / .docx` 等文件不会进入知识项列表；空态提示「请先更新目录」，但页面上不存在对应按钮。

**根因**：
- 创建流程只做参数校验并写入数据库，不 `mkdir`、不枚举目录、不入队任何索引任务。
- 路径存储只返回 `sourceDir`（`<dirname(rootPath)>/<baseId>/source`），全模块无目录枚举实现。
- 知识库 handler 目录下不存在 `scan / import` 类接口。

**修复方案**：
1. 新增「扫描目录」能力：递归枚举 `rootPath` 下的受支持扩展名（`.md / .txt / .pdf / .docx / .csv / .xlsx`），生成 `file` 类型知识项并批量入队索引。
2. 创建知识库成功后，**自动触发一次首扫**（异步，复用现有进度通道）。
3. 扫描时按**文件名去重**：已存在同名知识项则跳过，不重复创建。

**涉及文件（待确认）**：
- `src/main/utils/nodeServer/server/ai/knowledge/create.ts`（创建后触发首扫）
- 新增 `scanDirectory` 类 handler
- `src/main/utils/ai/tools/repository/KnowledgeWorkflowService.ts`（扫描与入队）
- `src/main/utils/nodeServer/store/ai/knowledge.ts`（按名查重、批量建项）

**验收判据**：
- 新建知识库后，目标目录内的受支持文件自动出现在知识项列表。
- 同名文件重复扫描不会产生重复知识项。

---

### KB-2 拖拽文件不读取内容，只填文件名

**现象**：在「添加知识项」弹窗中拖入文件，只会把去掉扩展名的文件名填进「名称」，不会读取文件内容，也不会上传/建项。

**根因**：
- 拖拽回调只做扩展名白名单 + 大小上限校验，随后仅设置表单 `name` 字段。
- 弹窗数据来源只有 `url` 与 `note` 两种，**没有 `file` 通道**；无 `FileReader`、无上传接口、无文件状态。
- 结果：拖拽的唯一价值是"自动填个名字"，文件内容仍需用户手动粘贴。

**修复方案（已选定方案 A）**：
1. 新增文件通道：新增 `itemAddFile` 类 handler，将文件复制到 `sourceDir`、创建 `file` 类型知识项并入队索引。
2. 前端拖拽后隐藏 `url / note` 切换，改走真实文件通道；保留扩展名与大小校验。
3. 去重同样按文件名处理。

**涉及文件（待确认）**：
- `src/renderer/packages/ide/src/features/.../ItemAddModal.tsx`（拖拽回调）
- 新增 `itemAddFile` handler + 工作流方法
- `src/renderer/src/apis/ai/knowledge.ts`（新增 API 封装）

**验收判据**：
- 拖入文件后，知识项内容可在预览中读到（非空分块）。
- 拖入不支持的类型/超大文件时给出明确提示，不静默失败。

---

### KB-3 添加知识项后预览为空（只有标题）【P0】

**现象**：添加笔记类知识项后，点击预览只有标题、无内容；列表行状态为「失败」（Tooltip 内含"文件不存在"）。

**根因链**：
1. 添加笔记时，快照文件写入 `sourceDir`（`<dirname(rootPath)>/<baseId>/source/note_<ts>.md`），但 `item.path` 只保存了**文件名** `note_<ts>.md`。
2. 索引任务拼路径时使用 `path.join(base.rootPath, item.path)`，指向 `<rootPath>/note_<ts>.md`，该位置**并无此文件**。
3. 索引服务首先执行存在性检查，文件不存在即抛错，被捕获后把项标记为 `failed`。
4. 该异常被吞掉、未向上抛出，任务显示"完成"，前端无任何提示；`chunkCount = 0`，预览渲染为空。

**交叉验证**：真正的「重新索引」流程使用 `getSourceDir + legacy rootPath fallback` 解析路径，**路径正确**——因此手动点一次「重新索引」内容就出来了，现象吻合。

**修复方案**：
1. 抽取统一的路径解析函数 `resolveItemFilePath(base, item)`：**`sourceDir` 优先、`rootPath` 兜底**，供所有索引任务共用。
2. 前置错误（文件不存在等）**向上抛出**，让任务进入失败态并向前端给出明确报错，禁止静默标记失败。

**涉及文件（待确认）**：
- `src/main/utils/ai/tools/repository/JobHandlers.ts`（add-item / reindex-item 路径解析）
- `src/main/utils/ai/tools/repository/ReindexService.ts`（错误抛出策略）
- `src/main/utils/ai/tools/repository/KnowledgePathStorage.ts`（路径解析入口）

**验收判据**：
- 新添加的笔记类知识项，无需手动重新索引即可预览到内容。
- 文件确实缺失时，任务明确失败并在前端可见，不再静默。

---

### KB-4 删除知识项后界面像"没删掉"

**现象**：点击删除并确认后，列表项仍然存在，看起来"删除没成功"。

**根因**：
- 删除请求只是把任务**入队**，数据库行由任务轮询执行时才真正删除。
- 前端收到成功回执后**立刻**刷新列表，此刻任务尚未执行，数据未变。
- 删除任务完成后**没有回推刷新**，不重开面板就会一直看到旧数据。

**修复方案**：
1. 删除 / 批量删除采用**乐观更新**：本地先移除对应行，失败时回滚。
2. 由进度轮询在任务进入终态时触发一次列表刷新，作为最终一致性兜底。

**涉及文件（待确认）**：
- 知识项列表组件（删除 / 批量删除处理）
- 进度轮询逻辑（终态回调）

**验收判据**：
- 删除后列表立即移除该项；任务失败时能回滚并提示。

---

### KB-5 知识项操作后列表不自动刷新【P0】

**现象**：新增知识项后列表不出现新项，必须关闭再打开面板才能看到；删除 / 批量操作后也存在不刷新问题。

**根因**：
- 新增成功回调只关闭弹窗并刷新统计信息，**没有向列表发出刷新信号**；列表组件也无刷新入参，仅在挂载时请求一次。
- 删除 / 批量操作虽调用了刷新，但受 KB-4 的异步延迟影响；之后同样没有二次刷新。
- 切换知识库时列表组件的 `useEffect([baseId])` 仅清空本地数据、不重新请求（待实机确认是否重发）。

**修复方案**：
1. 给知识项列表组件增加外部刷新触发（如 `refreshKey`），在以下时机自增：新增成功、删除/批量任务进入终态、批量操作完成。
2. 更彻底的做法：把知识项列表状态提升到父级或统一 store 管理，由父级驱动刷新。

**涉及文件（待确认）**：
- 知识库详情面板父组件（新增成功回调、刷新触发）
- 知识项列表组件（接收刷新入参）

**验收判据**：
- 新增知识项后列表立即出现新项，无需关闭重开。
- 删除 / 批量操作完成后列表与后端状态一致。

---

### KB-6 重新索引无目录扫描、无过程反馈

**现象**：点击「重新索引」后只弹一句「已触发重新索引」，看不出做了哪些操作。

**根因**：
- 重新索引只针对**已有知识项**做重建（读文件 → 分块 → 生成向量 → 重建索引 → 更新状态），**不扫描目录、不新增文件项**。对空库或未导入过文件的库等于空转。
- 前端只提示"已触发"，进度条约 5 秒后才轮询启动，任务通常已跑完；叠加 KB-5 的列表不刷新，分块数与预览变化都看不到。

**修复方案**：
1. **追加目录扫描**：重新索引时先按 KB-1 的规则扫描 `rootPath`，把新增文件按**文件名去重**后入队，再执行重建。
2. **过程可见化**：立即启动进度轮询，展示 `X/Y 项` 与当前项名；完成时汇总成功/失败项数、分块数变化，并刷新列表。
3. 按钮文案明确化（如「重建索引（并扫描目录）」），避免用户误以为它只做增量。

**涉及文件（待确认）**：
- `src/main/utils/nodeServer/server/ai/knowledge/reindex.ts`
- `src/main/utils/ai/tools/repository/ReindexService.ts`（扫描 + 重建）
- 前端重新索引按钮与进度组件

**验收判据**：
- 对含新文件的知识库执行重新索引后，新文件被导入且索引完成。
- 执行过程中能看到进度与当前项，完成后有结果汇总。

---

## 三、建议实施顺序

1. **KB-3**（预览为空）—— 用户白添加，影响最直接。
2. **KB-5**（列表不刷新）—— 与 KB-3 同属 P0，一起修可形成闭环。
3. **KB-4**（删除乐观更新）—— 依赖 KB-5 的刷新机制。
4. **KB-2**（拖拽真实通道）—— 依赖 KB-3 的路径修复。
5. **KB-1 / KB-6**（目录扫描）—— 共用扫描与去重实现，建议合并设计。

---

## 四、待确认事项

- 目录扫描支持的扩展名白名单是否需要扩展（当前候选：`.md / .txt / .pdf / .docx / .csv / .xlsx`）。
- 首扫触发是否需要开关（避免大目录新建即长时间扫描）。
- 切换知识库时列表是否重发请求，需实机验证后决定是否一并修复。
- 上述「涉及文件」标注为**待确认**的条目，需在实施前逐一定位到确切路径与函数名。

---

## 五、实施记录

> change：`openspec/changes/knowledge-base-fix/`；Design Doc：`docs/superpowers/specs/2026-10-12-knowledge-base-fix-design.md`；Plan：`docs/superpowers/plans/2026-10-12-knowledge-base-fix.md`。

### 实施范围

- **后端**：`KnowledgePathStorage.ts`（新增 `resolveItemFilePath`）、`JobHandlers.ts`（统一解析 + scan 处理）、`ReindexService.ts`（错误向上抛 + 重建汇总）、`KnowledgeWorkflowService.ts`（新增 `scanDirectory` / `addFile`）、`JobTypes.ts` / `JobManager.ts`（新增 `scan` 类型与派发）、`knowledgeFileTypes.ts`（白名单/大小常量）、新增 handler `scanDirectory.ts` / `itemAddFile.ts`、`consts/router.ts` / `router/ai/basics.ts`（枚举与注册）、`create.ts`（首扫）、`reindex.ts`（复用重建含扫描）。
- **前端**：`apis/ai/knowledge.ts`（新增 `useAIKnowledgeItemAddFile` / `useAIKnowledgeScanDirectory`）、`ItemAddModal.tsx`（真实文件通道）、`KnowledgeItemList.tsx`（`refreshKey` + 切换重拉 + 乐观删除）、`KnowledgeDetailPanel/index.tsx`（联动刷新 + 扫描按钮 + 重索引可见化）、`utils/fileDrop.ts`（拖拽路径解析）。

### 与方案的差异

- **前端路径修正**：任务文档所述 `src/renderer/packages/ide/src/features` 有误；知识库管理页实际位于 `src/renderer/src/features/ai/pages/KnowledgeBase/`（`packages/ide` 仅含对话侧知识库引用）。
- **拖拽路径获取**：Electron 42 已移除 `File.path`，改为优先 `webUtils.getPathForFile`（preload 暴露），回退旧版 `File.path`。
- **JobType**：仅新增 `'scan'`；文件导入在 `itemAddFile` handler 内同步复制并经既有 `'add-item'` 任务索引，未新增 `'add-file'` 任务类型（避免死类型）。
- **前端白名单/大小对齐后端**：`.md / .txt / .pdf / .docx / .csv / .xlsx`，上限 50MB（原前端为 9 种含 `.doc/.json/.html`、10MB，与后端解析能力不符）。
- **额外入口**：在详情面板新增「扫描目录」按钮，对应空态「请先更新目录」的缺失入口。

### 验收结果

- `pnpm run typecheck`：通过。
- `pnpm exec eslint <改动文件>`：通过。
- `pnpm run rules:check`：通过（无注释溯源违规）。
- `pnpm exec jest src/main/utils/ai/tools/repository src/main/utils/nodeServer/server/ai/knowledge`：**18 套件 / 109 用例全部通过**；新增 `knowledgePathResolve.test.ts`（4 例）、`knowledgeScanDirectory.test.ts`（2 例）。
