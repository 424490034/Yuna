# 知识库对标 Cherry Studio — 技术设计

## 一、三层架构决策

```
┌──────────────────────────────────────────────────────────────────┐
│                    渲染层 (Renderer)                              │
│  KnowledgeBase/index.tsx  → 详情面板  → 操作弹窗                  │
│  + 分组导航  + URL/笔记添加入口  + 冲突检测弹窗                   │
│  + 恢复知识库弹窗                                                 │
├──────────────────────────────────────────────────────────────────┤
│                    API 层 (nodeServer)                            │
│  knowledge/create | edit | delete | list | detail                │
│  + item/list | chunk/list | reindex | itemStats                   │
│  + item/add (URL/Note) | group CRUD | restore | conflictDetect   │
├──────────────────────────────────────────────────────────────────┤
│                    存储层 (Store)                                 │
│  AIKnowledgeStore → SQLite (knex)                                │
│  + KnowledgeIndexStore → SQLite (better-sqlite3)                 │
│  + KnowledgeRerankService → AI SDK                              │
│  + KnowledgeGroupService → 分组 CRUD                             │
├──────────────────────────────────────────────────────────────────┤
│                    搜索层 (Search)                                │
│  KnowledgeSearchService → 向量  |  BM25  |  RRF 混合              │
│  搜索流程: 粗排(向量+BM25) → 精排(rerank) → 阈值过滤 → 返回      │
└──────────────────────────────────────────────────────────────────┘
```

## 二、方案选型

### 2.1 Rerank 集成

**方案**：在 `KnowledgeSearchService` 中增加 rerank 阶段，复用现有 `EmbeddingService` 的 provider 调用模式。

```
搜索流程: query → embedding → 粗排(向量/BM25/RRF) → rerank → 阈值过滤 → 返回
```

- 使用 AI SDK 的 rerank 能力（如 Cohere rerank）
- 可选配置，不配置时跳过 rerank 阶段
- 新增 `rerank` 分数类型（`ranking`）

### 2.2 向量索引优化

**方案**：新建 `KnowledgeIndexStore` 表，为每个知识库创建独立的向量索引，使用 better-sqlite3 直接操作。

原因：
- 当前方案全表扫描 + JS 余弦相似度，知识库数据量大时性能极差
- 新建索引存储不影响现有 `AIKnowledgeChunk` 表
- 类似 Cherry Studio 的 `index.sqlite` 设计

实现：
```
AIKnowledgeChunkStore (现有，保留)
  + vector BLOB

KnowledgeIndexStore (新增)
  + baseId, chunkId, vector (Float32Array BLOB)
  + 专用索引: idx_knowledge_vector_base_id
  + 向量搜索: 在 C++ 层或 better-sqlite3 中执行
```

### 2.3 URL/笔记来源

**方案**：在 `KnowledgeItemType` 枚举中新增 `url` 和 `note` 类型，复用现有 `KnowledgeItem` 模型。

- **URL**: 输入 URL → 读取网页内容 → 保存为 markdown 快照 → 索引
- **笔记**: 输入文本内容 → 保存为 markdown 快照 → 索引
- 两者都复用现有 `ReindexService` 的索引流程

### 2.4 分块策略

**方案**：在 `TextChunker` 中增加 `chunkStrategy` 和 `chunkSeparator` 参数。

| 策略 | 描述 |
|------|------|
| structured | 按文档结构（标题/Markdown 块）分块 |
| delimiter | 按指定分隔符（如 `\n\n`）分块 |

### 2.5 知识库分组

**方案**：在 `AIKnowledgeModel` 中新增 `groupId` 字段，支持将知识库分组管理。

- 渲染层：左侧导航栏增加分组菜单
- 存储层：`AIKnowledgeStore` 新增 `group` 字段
- 提供 `KnowledgeGroupService` 进行分组 CRUD

### 2.6 知识库恢复

**方案**：提供 `restoreKnowledgeBase` 接口，从已有的知识库配置和数据中恢复创建新知识库。

- 保留 `embeddingModelId` 和 `dimensions` 配对
- 保留 `chunkSize`、`chunkOverlap` 等 RAG 参数
- 重新索引所有知识项

### 2.7 来源冲突处理

**方案**：在添加知识项时检测同名来源冲突，提供三种策略。

| 策略 | 行为 |
|------|------|
| rename | 自动重命名（添加数字后缀） |
| detect | 检测冲突，返回冲突列表让用户选择 |
| replace | 替换已存在的同名项 |

### 2.8 状态机增强

**方案**：扩展 `KnowledgeItemStatus` 和 `KnowledgeBaseStatus` 枚举。

```typescript
// 知识项状态
type KnowledgeItemStatus =
  | 'idle' | 'preparing' | 'processing' | 'reading'
  | 'embedding' | 'completed' | 'failed' | 'deleting';

// 知识库状态
type KnowledgeBaseStatus = 'completed' | 'failed';

// 错误码
type KnowledgeItemErrorCode = 'directory_not_migrated' | 'indexing_interrupted';
type KnowledgeBaseErrorCode = 'missing_embedding_model' | 'missing_vector_store';
```

### 2.9 搜索增强

**方案**：在 `KnowledgeSearchService` 中增强搜索质量。

- **BM25 关键词排序**：替代当前简单词频匹配
- **分数语义区分**：`relevance`（向量）vs `ranking`（BM25/RRF/rerank）
- **阈值对混合搜索正确应用**

## 三、数据流

```
创建知识库
  └→ AIKnowledgeStore.createKnowledge()
     └→ 保存 RAG 配置（含 chunkStrategy、chunkSeparator、groupId）

添加知识项
  └→ 来源类型：file / url / note / directory
     └→ 冲突检测 → 复制/快照 → 创建 item 记录
        └→ ReindexService.reindexItem()
           └→ 读取内容 → 分块 → 嵌入 → 存储 chunks
              └→ 同步写入 KnowledgeIndexStore

搜索
  └→ KnowledgeSearchService.search()
     └→ 粗排: 向量搜索(BM25/余弦) + RRF 混合
        └→ 精排: rerank(可选)
           └→ 阈值过滤 → 返回结果
```

## 四、文件变更清单

| 层 | 文件 | 变更类型 |
|----|------|---------|
| 类型 | `nodeServer/types/ai/knowledgeType.ts` | 修改 |
| 存储 | `nodeServer/store/ai/knowledge.ts` | 修改 |
| 搜索 | `ai/tools/repository/KnowledgeSearchService.ts` | 修改 |
| 重排 | `ai/tools/repository/KnowledgeRerankService.ts` | 新增 |
| 索引 | `ai/tools/repository/KnowledgeIndexStore.ts` | 新增 |
| 分块 | `ai/tools/repository/TextChunker.ts` | 修改 |
| 分组 | `nodeServer/store/ai/knowledgeGroup.ts` | 新增 |
| 恢复 | `nodeServer/server/ai/knowledge/restore.ts` | 新增 |
| 冲突 | `nodeServer/server/ai/knowledge/conflictDetect.ts` | 新增 |
| 知识项 | `nodeServer/server/ai/knowledge/itemAdd.ts` | 新增 |
| 渲染层 | `KnowledgeBase/` 目录下相关组件 | 修改 |
| 常量 | `KnowledgeBase/consts/knowledgeForm.ts` | 修改 |
| API | `renderer/src/apis/ai/knowledge.ts` | 修改 |