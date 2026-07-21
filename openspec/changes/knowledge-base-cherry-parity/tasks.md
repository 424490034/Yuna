# 知识库对标 Cherry Studio — 任务清单

## 优先级说明

- P0: 核心功能，必须实现
- P1: 重要功能，提升体验
- P2: 增强功能，可为后续迭代

---

## P0 — 核心功能

### 1. 类型定义扩展

- [x] 1.1 扩展 `KnowledgeItemType` 新增 `url` 和 `note` 类型
- [x] 1.2 扩展 `KnowledgeItemStatus` 新增 `preparing`、`processing`、`deleting` 状态
- [x] 1.3 新增 `KnowledgeItemErrorCode` 和 `KnowledgeBaseErrorCode` 错误码枚举
- [x] 1.4 扩展 `AIKnowledgeModel` 新增 `chunkStrategy`、`chunkSeparator`、`groupId` 字段
- [x] 1.5 新增 `KnowledgeSearchScoreKind` 和 `KnowledgeSearchResult` 增强类型
- [x] 1.6 更新 `KnowledgeOperateFormKeys` 和 `KnowledgeOperateFormValues` 前端表单类型

### 2. 数据库 Schema 迁移

- [x] 2.1 新增 `chunkStrategy`、`chunkSeparator` 字段到知识库主表
- [x] 2.2 新增 `groupId` 字段到知识库主表
- [x] 2.3 新增知识库分组表 `AIKnowledgeGroupStore`
- [x] 2.4 新增专用向量索引表 `KnowledgeVectorIndexStore`（使用独立 SQLite 文件）
- [x] 2.5 知识项表新增 `source`、`data` 字段（JSON 存储来源元数据）

### 3. 搜索增强

- [x] 3.1 实现 BM25 关键词排序算法（替代当前简单词频匹配）
- [x] 3.2 在 `KnowledgeSearchService` 返回结果中增加 `scoreKind` 字段
- [x] 3.3 实现 `KnowledgeRerankService`（可选 rerank 阶段）
- [x] 3.4 搜索流程增加 rerank 精排阶段（可选）
- [x] 3.5 优化阈值对不同搜索模式的正确应用

### 4. 向量索引优化

- [x] 4.1 创建 `KnowledgeIndexStore` 类（使用 better-sqlite3）
- [x] 4.2 实现向量写入 `KnowledgeIndexStore`
- [x] 4.3 实现向量搜索（批量余弦相似度计算）
- [x] 4.4 索引时同步写入 `KnowledgeIndexStore`
- [x] 4.5 搜索时使用 `KnowledgeIndexStore` 替代全表扫描

---

## P1 — 重要功能

### 5. URL/笔记知识项

- [x] 5.1 实现 `itemAdd` API（支持 URL 和 note 类型）
- [x] 5.2 实现 URL 内容读取和 markdown 快照
- [x] 5.3 实现笔记内容保存和 markdown 快照
- [x] 5.4 前端新增 URL/笔记添加入口（在详情面板中）
- [x] 5.5 复用现有 `ReindexService` 的索引流程

### 6. 分块策略

- [x] 6.1 在 `TextChunker` 中增加 `chunkStrategy` 参数
- [x] 6.2 实现 `structured` 策略（按 Markdown 结构分块）
- [x] 6.3 实现 `delimiter` 策略（按指定分隔符分块）
- [x] 6.4 前端表单新增 chunkStrategy 和 chunkSeparator 配置项

### 7. 知识库分组

- [x] 7.1 实现 `KnowledgeGroupService` 后端 CRUD
- [x] 7.2 实现分组 API（create/rename/delete/list）
- [x] 7.3 前端左侧导航栏增加分组菜单
- [x] 7.4 知识库列表支持按分组过滤

### 8. 知识库恢复

- [x] 8.1 实现 `restoreKnowledgeBase` API
- [x] 8.2 保留原知识库的 RAG 配置
- [x] 8.3 将知识项重新添加到新知识库并触发索引
- [x] 8.4 前端新增恢复知识库入口

### 9. 来源冲突处理

- [x] 9.1 实现冲突检测逻辑（按 name/type 检测）
- [x] 9.2 实现 `rename` 策略（自动添加数字后缀）
- [x] 9.3 实现 `detect` 策略（返回冲突列表）
- [x] 9.4 实现 `replace` 策略（替换已存在项）
- [x] 9.5 前端新增冲突解决弹窗

### 10. 状态机增强

- [x] 10.1 知识项状态机增加 `preparing`、`processing`、`deleting` 状态
- [x] 10.2 更新 `ReindexService` 状态流转
- [x] 10.3 实现错误码到 UI 文本的映射（i18n 支持）
- [x] 10.4 前端状态标签更新（新增状态颜色映射）

---

## P2 — 增强功能

### 11. 前端交互增强

- [x] 11.1 知识库创建表单增加 chunkStrategy 和 chunkSeparator 配置
- [x] 11.2 知识库列表卡片增加分组标签
- [x] 11.3 详情面板增加 URL/笔记添加按钮
- [x] 11.4 详情面板增加恢复知识库按钮
- [x] 11.5 搜索结果显示分数类型（relevance/ranking）

### 12. 测试与验证

- [x] 12.1 搜索增强单元测试（BM25、rerank、分数语义）
- [x] 12.2 向量索引单元测试（写入/搜索/性能）
- [x] 12.3 知识项类型扩展测试（URL/笔记添加和索引）
- [x] 12.4 冲突检测逻辑测试
- [x] 12.5 状态机流转测试
- [x] 12.6 端到端集成测试（创建→添加→搜索→恢复）

---

## 依赖关系

```
P0:
  1(类型) → 2(Schema) → 3(搜索增强) + 4(向量索引)
  3(搜索) 依赖 1(类型)
  4(向量索引) 依赖 2(Schema)

P1:
  5(URL/笔记) 依赖 1(类型) + 2(Schema)
  6(分块策略) 依赖 1(类型)
  7(分组) 依赖 1(类型) + 2(Schema)
  8(恢复) 依赖 1(类型) + 2(Schema)
  9(冲突) 依赖 5(URL/笔记)
  10(状态机) 依赖 1(类型)

P2:
  11(前端) 依赖 P0 + P1
  12(测试) 依赖 P0 + P1
```

## 任务统计

- P0: 16 个任务
- P1: 19 个任务
- P2: 9 个任务
- 总计: 44 个任务