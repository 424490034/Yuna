# 知识库检索链路修复 · 换机器实测文档

> 适用版本：vite 分支（提交包含「知识库检索修复 + 批次 1 正确性闭环」）
> 目标读者：需要在另一台机器上独立复现并判定通过/不通过的人
> 定位：本文只讲「怎么测、看什么、怎么判」，实现细节与设计决策不在本文范围
> 前置：本仓库的自动化回归已全绿（见文末第八节）；本文覆盖自动化无法替代的真机验证

---

## 一、本轮改动清单

每条给出「现象 → 根因 → 改动位置 → 判定信号」，判定信号即实测时该看到的可观测结果。

### 1.1 问题 A：详情抽屉内弹框被抽屉遮挡、点不动

| 项 | 内容 |
| --- | --- |
| 现象 | 新增知识库后打开「查看详情」抽屉，抽屉内打开的任何弹框都被抽屉整体覆盖，无法输入/点击 |
| 根因 | 弹框的 `getContainer` 被显式指向 `#ai-content-wrapper`，该节点位于 `Wrapper { position: relative; z-index: 10 }` 形成的叠上下文内，弹框自身 z-index 再高也被困在该层，低于抽屉 |
| 改动 | `KnowledgeBase/components` 下 11 个文件的弹框/消息去掉显式 `getContainer`，回到「挂到当前窗口容器」的默认行为；两处静态 `Modal.confirm` 补上窗口容器挂载 |
| 判定信号 | 抽屉内的「添加知识项」「RAG 配置」「删除确认」等弹框浮在抽屉之上，输入框可聚焦、按钮可点击 |

涉及文件（`src/renderer/src/features/ai/pages/KnowledgeBase/components/` 下）：
`ConflictModal.tsx`、`FilePreview.tsx`、`GroupNav.tsx`、`ItemAddModal.tsx`、`KnowledgeHeader.tsx`、`KnowledgeListCard.tsx`、`KnowledgeOperateModal/KnowledgeOperateForm.tsx`、`KnowledgeDetailPanel/index.tsx`、`KnowledgeDetailPanel/KnowledgeItemList.tsx`、`RecallTestPanel.tsx`、`RagConfigPanel/index.tsx`

### 1.2 问题 B：知识库里有文档却检索不出内容（三处独立缺陷）

**B-1 向量检索的 `target_type` 与写入端不一致（向量召回恒空）**

| 项 | 内容 |
| --- | --- |
| 现象 | 向量/混合检索永远返回空，且不报错 |
| 根因 | `search_text` 写入端用 `'unit'`，读取端向量检索 SQL 用 `'search_unit'` 做等值条件 → JOIN 恒不命中 |
| 改动 | 新增常量模块 `knowledgeIndexTargetType.ts`（`'unit'`），写入 / 删除 / 读取三处统一引用 |
| 判定信号 | 向量检索能返回结果；索引库 `search_text.target_type` 全部为 `unit` |
| 改动文件 | `src/main/utils/ai/tools/repository/VectorSearchDriver.ts`、`KnowledgeIndexStore.ts`、新增 `knowledgeIndexTargetType.ts` |

> 重要：写入端一直是 `'unit'`，因此**存量知识库无需重建索引即可恢复检索**。

**B-2 混合检索拿 RRF 融合分去比相似度阈值（默认配置下恒空）**

| 项 | 内容 |
| --- | --- |
| 现象 | 默认配置（混合搜索 + 阈值 0.5）下检索恒空 |
| 根因 | 融合分是 RRF 排名倒数（量级 ≈0.008~0.017），却被当作相似度与阈值 0.5 比较，结果全被丢弃 |
| 改动 | 阈值改为只作用于 `relevance`（向量余弦）分数，不再作用于 `ranking`（BM25 / 融合分）；索引层不再承担阈值过滤 |
| 判定信号 | 混合搜索模式下，即使阈值仍为 0.5，也能返回结果 |
| 改动文件 | `KnowledgeSearchService.ts`、`KnowledgeIndexStore.ts` |

**B-3 重建材料时旧 FTS 行删不掉（脏召回）**

| 项 | 内容 |
| --- | --- |
| 现象 | 重新索引后仍会召回已被替换的旧内容 |
| 根因 | `search_text` 以分块 ID 为 `target_id`，重建却用材料 ID 删除 → 命中 0 行，旧行残留 |
| 改动 | 重建时按「旧分块 ID 逐条删除」；正文读取同样改用统一常量 |
| 判定信号 | 重新索引后搜不到旧文本；索引健康无残留 |

### 1.3 批次 1 优化（正确性闭环）

**A. 分块语义统一为 token**
`chunkSize` / `chunkOverlap` 的口径正式为 token，内部按整篇文档的 chars/token 比例换算为字符预算（消除此前「分块按字符、本地嵌入按 token」的双口径）。
判定信号：RAG 配置标注 tokens；详情页摘要显示「分块: 1024 tokens / 重叠: 200 tokens」。
改动文件：`TextChunker.ts`、`RagConfigPanel/ChunkingSection.tsx`、`KnowledgeDetailPanel/index.tsx`。

**B. 阈值默认值改 0 + 存量一次性迁移**
新建知识库默认阈值 0；仍是历史默认 0.5 的存量库被一次性迁移为 0（迁移标记 `AI_KNOWLEDGE_RAG_DEFAULTS_MIGRATED`，失败不写标记以便下次重试）；非 0.5 的用户自定义阈值不动。
判定信号：新建库阈值为 0；迁移日志出现。
改动文件：`store/ai/knowledge.ts`、`consts/index.ts`、`RagConfigPanel/RetrievalSection.tsx`。

**C. 索引对账 + 启动自愈 + UI 一键修复**
新增一致性对账（缺 FTS 正文行 / 缺向量 / 孤立正文行）与修复能力，接入启动恢复，并新增 `POST /ai/knowledge/health` 与详情抽屉「索引健康」区块。
判定信号：健康一致时绿色提示；异常时黄色告警 + 一键修复；启动日志出现对账结果。
改动文件：新增 `KnowledgeIndexReconcileService.ts`、`nodeServer/server/ai/knowledge/health.ts`；`KnowledgeIndexStore.ts`、`KnowledgeStartupRecovery.ts`、`nodeServer/router/ai/basics.ts`、`nodeServer/consts/router.ts`、`renderer/src/apis/ai/knowledge.ts`、`KnowledgeDetailPanel/index.tsx`。

---

## 二、换机器环境准备

| 项 | 要求 | 说明 |
| --- | --- | --- |
| Node | 24.15.0 | 见 `.nvmrc`；`package.json` 的 `engines.node` 为 `>=24.15.0` |
| pnpm | 10.28.2 | `packageManager` 指定版本 |
| 依赖与原生二进制 | `pnpm run install:all` | 含 `better-sqlite3` 的 electron-rebuild、rg/uv/mise/bun、ffmpeg 等；首次会较长 |
| 启动方式 | `pnpm start:debug` | CDP :9222 / Inspector :9229 / 独立 userData；日志见 `output-debug.txt` |
| 就绪探测 | `node_modules/.cache/yuna-debug/ready.json` | 文件出现即就绪；`servePort` 字段为 nodeServer 实际端口 |
| 数据集 | 准备一个含真实文档的目录 | 例：`D:\docs\work`（md / txt / pdf / docx 均可） |
| 向量链路（可选） | 知识库需配置嵌入模型 | 选用本地嵌入模型时，首次需在模型设置中完成下载 |

> 只需跑实测、不打包时：`pnpm install` + `pnpm run rebuild`（重建 better-sqlite3 的 electron ABI）即可。

启动与等待就绪：

```bash
pnpm start:debug
# 另开一个终端，轮询到 ready.json 出现（主进程重启窗口期会短暂消失再出现）
```

调试态 userData（隔离，不影响日常实例）：`node_modules/.cache/yuna-debug-userdata`。
知识库索引库路径：`<userData>/knowledge/<baseId>/index.sqlite`。

---

## 三、实测用例

每条包含：目标 / 前置 / 步骤 / 预期 / 取证。

### TC-01 抽屉内弹框层级（对应问题 A）

- **前置**：应用已启动，至少存在 1 个知识库
- **步骤**：
  1. 进入 AI 页面 → 知识库 → 在某个知识库卡片点「查看详情」打开抽屉
  2. 在抽屉内依次打开：`添加知识项` 弹窗、`RAG 配置` 弹窗、某个知识项的删除确认、文件预览；并触发一次成功/失败提示（消息条）
  3. 关闭抽屉，在知识库列表页触发：知识库删除确认、分组删除确认
- **预期**：每个弹框都浮在抽屉（或页面）之上；输入框可聚焦输入、按钮可点击；不出现「弹框在抽屉后面、点击无响应」；消息提示不被遮挡
- **取证**：逐个弹框截图

### TC-02 端到端：新建知识库 → 添加文档 → 能召回（问题 B 主验证）

- **前置**：准备 `D:\docs\work`（或任意含真实文档的目录）
- **步骤**：
  1. 点「新建知识库」，指定根目录
  2. 在详情抽屉点「添加知识项」，加入该目录下的文档
  3. 等待索引完成（知识项状态变为已完成）
  4. 在抽屉「召回测试」区块的输入框（placeholder：`输入搜索查询内容...`）输入文档中确实存在的词，点「搜索」
- **预期**：至少返回 1 条结果，显示排名 / 分数 / 来源；不再是「0 结果」
- **取证**：召回结果截图（含结果条数与来源文件）

### TC-03 向量召回契约（对应 B-1）

- **前置**：TC-02 的知识库已配置嵌入模型并完成索引
- **步骤**：
  1. 打开「RAG 配置」，把搜索模式设为「向量搜索」并保存
  2. 在「召回测试」用同一查询词检索
  3. 打开 `output-debug.txt`，检索 `KnowledgeIndexStore` 相关行
- **预期**：
  - 向量搜索能返回结果（不再是空）
  - 日志可见 `[KnowledgeIndexStore] 已启用 SqliteVecDriver（原生向量搜索）`（或回退 JS 余弦的提示）
  - 索引库 `search_text` 表中 `target_type` 取值唯一且为 `unit`
- **取证**：召回截图 + 日志片段 +（可选）索引库查询结果

### TC-04 混合检索阈值不误杀（对应 B-2）

- **前置**：TC-02 的知识库，搜索模式为「混合搜索」
- **步骤**：把 RAG 配置里的相似度阈值保留在 0.5（若已是 0 则手动调回 0.5）→ 用「召回测试」检索一个相关度一般的词
- **预期**：仍能返回结果（ranking 分数不受阈值过滤）
- **取证**：召回截图 + RAG 配置截图（显示阈值 0.5）

### TC-05 阈值默认值 0 与存量迁移（对应批次 1-B）

- **前置**：机器上存在升级前创建的存量知识库
- **步骤**：
  1. 升级到本版本前，记录某个存量库的阈值（RAG 配置中查看）
  2. 启动本版本，打开 `output-debug.txt`
  3. 在 RAG 配置中查看存量库与新建库的阈值
- **预期**：
  - 新建知识库的阈值为 0
  - 「阈值为 0.5（历史默认）」的存量库被自动改为 0，日志出现迁移完成行（形如 `[AIKnowledgeStore] 相似度阈值默认值迁移完成: N 个知识库`）
  - 之前被用户改成其它值（非 0.5）的库保持不变
- **取证**：迁移日志片段 + RAG 配置截图
- **注意**：迁移只执行一次，已写入标记 `AI_KNOWLEDGE_RAG_DEFAULTS_MIGRATED` 后不会重跑

### TC-06 分块 token 语义（对应批次 1-A）

- **步骤**：
  1. 打开「RAG 配置」→ 分块设置，观察字段标签
  2. 关闭弹框，看详情页的 RAG 配置摘要标签
- **预期**：
  - 字段标签为「分块大小（tokens）」「分块重叠（tokens）」
  - 摘要显示「分块: 1024 tokens / 重叠: 200 tokens」
- **行为验证（可选，需重建）**：对英文占比高的文档执行「重新索引」，块数应明显少于旧字符口径
- **取证**：配置面板截图 + 摘要截图

### TC-07 重建清理旧 FTS 行（对应 B-3）

- **步骤**：
  1. 记住某个知识项中的一段独有文本
  2. 修改该源文件内容（去掉那段独有文本）
  3. 对该知识项执行「批量重新索引」或单项重新索引
  4. 用那段独有文本做召回测试
- **预期**：检索不到已被删除的旧文本；索引健康保持「一致」
- **取证**：召回截图（0 条）+ 索引健康截图

### TC-08 索引健康巡检 + 一键修复（对应批次 1-C）

- **步骤**：
  1. 打开任意知识库的详情抽屉，查看「索引健康」区块
  2. 若为告警态，点「一键修复」观察 loading 与结果提示
  3. （可选）直接请求接口：
     ```bash
     # servePort 取自 node_modules/.cache/yuna-debug/ready.json 的 servePort 字段
     curl -X POST http://127.0.0.1:<servePort>/api/ai/knowledge/health \
       -H "Content-Type: application/json" -d "{\"baseId\":1}"
     ```
- **预期**：
  - 一致时绿色提示：`索引一致：共 N 个索引分块，未发现缺失项`
  - 异常时黄色告警，含异常知识项数与残留索引条数描述；「一键修复」按钮有 loading，完成后提示 `已提交 N 个知识项重新索引` 或 `已清理索引残留数据`
  - 接口返回 `{ health: { baseId, unitCount, chunkCount, orphanSearchTextCount, issues, healthy } }`
- **取证**：区块截图 +（可选）接口返回体

### TC-09 启动自愈（对应批次 1-C）

- **前置**：能构造出索引不一致（例如通过异常中断索引、或手工删除部分索引行）
- **步骤**：重启应用（重启 `pnpm start:debug` 或触发主进程重启），观察启动日志
- **预期**：日志出现 `[KnowledgeStartupRecovery] 索引对账完成: N 个知识库存在索引问题，已入队重索引 M 项`；启动后详情页「索引健康」恢复一致
- **取证**：启动日志片段 + 修复后的索引健康截图

---

## 四、取证通道

| 通道 | 位置 / 方式 | 适用 |
| --- | --- | --- |
| UI | 详情抽屉「索引健康」区块、RAG 配置标签、召回测试结果 | TC-01 ~ TC-09 |
| stdout 日志 | 根目录 `output-debug.txt` | 迁移 / 对账 / 驱动加载 |
| 持久日志 | `node_modules/.cache/yuna-debug-userdata/logs/main.log` | 主进程结构化日志 |
| HTTP | `POST http://127.0.0.1:<servePort>/api/ai/knowledge/health`，body `{"baseId":<id>}`（可选 `"repair":true`） | TC-08 客观取证 |
| 就绪信息 | `node_modules/.cache/yuna-debug/ready.json`（`pid` / `servePort`） | 启动与端口 |
| 索引库 | `<userData>/knowledge/<baseId>/index.sqlite` 的 `search_text.target_type` | TC-03 |

关键日志关键字（用于检索 `output-debug.txt` / `main.log`）：

- `[KnowledgeIndexStore] 已启用 SqliteVecDriver（原生向量搜索）`
- `[AIKnowledgeStore] 相似度阈值默认值迁移完成`
- `[KnowledgeIndexReconcile] 已修复:`
- `[KnowledgeStartupRecovery] 索引对账完成:`

**索引库直查的注意点**：`better-sqlite3` 已被 `electron-rebuild` 成 electron ABI，**不要用系统 `node` 直接 require 打开索引库**（会报 `NODE_MODULE_VERSION` 不匹配）。优先走 UI 或 health 接口；确需直查请用系统 `sqlite3` CLI：

```bash
sqlite3 "<userData>/knowledge/<baseId>/index.sqlite" \
  "select target_type, count(*) from search_text group by target_type;"
# 期望：仅一行 unit|N
```

---

## 五、结果记录表（实测时填写）

| 用例 | 结果（PASS / FAIL / 跳过） | 证据（截图/日志文件） | 备注 |
| --- | --- | --- | --- |
| TC-01 抽屉内弹框层级 |  |  |  |
| TC-02 端到端召回 |  |  |  |
| TC-03 向量召回契约 |  |  |  |
| TC-04 混合阈值不误杀 |  |  |  |
| TC-05 阈值默认值迁移 |  |  |  |
| TC-06 分块 token 语义 |  |  |  |
| TC-07 重建清理旧索引 |  |  |  |
| TC-08 索引健康 + 一键修复 |  |  |  |
| TC-09 启动自愈 |  |  |  |

负面结果请附最小复现步骤与对应日志时间点。

---

## 六、已知前置条件与坑

1. **分块 token 口径只对「重新索引后」生效**：已有分块需重建索引才会按 token 口径重切（详情页「重新索引」/ 知识项「批量重新索引」）。
2. **阈值迁移只跑一次**：标记为 `AI_KNOWLEDGE_RAG_DEFAULTS_MIGRATED`；迁移失败时不写标记，下次启动会重试。
3. **向量链路依赖嵌入模型**：未配置嵌入模型时知识库走关键词路径，不具备向量召回能力，TC-03 将退化（此时按「关键词能召回」判定）。
4. **索引健康告警不只是"报错"**：它描述的是「有分块但检索召不回」的静默失效，属真实故障，建议修复。
5. **调试实例 userData 与日常实例隔离**：重置只删 `node_modules/.cache/yuna-debug-userdata` 即可，不影响日常数据。
6. **`scripts/inspector-eval.mjs` 内置端口为 9230**（IDE 会话）；主窗口会话 Inspector 为 9229。若要用它做深度取证，注意端口差异，或改用本文的 health 接口通道。
7. **首次加载偶发空白**：应用偶发停在 React 未挂载状态，`node scripts/cdp-driver.mjs eval "location.reload()"` 后可恢复（与应用启动时序有关，非本次改动引入）。

---

## 七、重置与回滚

**重置调试数据**（清空调试实例的 store、数据库与日志）：

```bash
# 关闭调试会话后删除该目录
rm -rf node_modules/.cache/yuna-debug-userdata
```

**只重置某个知识库的索引**：删除 `<userData>/knowledge/<baseId>/index.sqlite` 后重新索引。

**代码回滚**：按提交记录回退本批次涉及的文件（主进程 `src/main/utils/ai/tools/repository/`、`src/main/utils/nodeServer/`、`src/main/utils/aiRuntime/core/KnowledgeStartupRecovery.ts`；渲染层 `src/renderer/src/features/ai/pages/KnowledgeBase/`、`src/renderer/src/apis/ai/knowledge.ts`）。

---

## 八、自动化回归基线（实测前建议先跑）

```bash
# 知识库链路 + 启动恢复相关单测
npx jest --ci src/main/utils/ai/tools/repository/__tests__ src/main/utils/aiRuntime/core/__tests__/KnowledgeStartupRecovery.test.ts

# 类型检查（主进程 / 渲染进程）
node node_modules/@typescript/native-preview/bin/tsgo --noEmit -p tsconfig.main.json
node node_modules/@typescript/native-preview/bin/tsgo --noEmit -p tsconfig.renderer.json

# 规范门禁（含注释溯源）
pnpm run rules:check
```

期望：单测全绿（16 套件 / 106 例）；两个 tsgo 均 0 错误；`rules:check` 通过。
若扩展跑 `src/main/utils/aiRuntime/core/__tests__` 全量，期望 37 套件 / 380 例全绿。

本轮新增/重写的回归套件（用于锁定上述缺陷，不应删改）：

- `knowledgeVectorTargetType.test.ts` —— 向量检索 `target_type` 契约
- `knowledgeIndexHybridThreshold.test.ts` / `knowledgeSearchHybridThreshold.test.ts` —— 阈值为 ranking/relevance 的语义边界
- `knowledgeIndexRebuildMaterial.test.ts` —— 重建旧索引清理
- `knowledgeTextChunkerTokens.test.ts` —— 分块 token 语义
- `knowledgeIndexReconcile.test.ts` —— 索引对账与修复
