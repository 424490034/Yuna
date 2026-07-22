## Why

第一轮知识库对标 Cherry Studio 已完成（归档于 `knowledge-base-cherry-parity`），涵盖了 URL/笔记来源、向量索引、BM25 搜索、rerank 精排、分块策略、分组管理、恢复、冲突检测等核心功能补齐。然而，最新的深度对比分析发现了一批此前未覆盖的优化项，涵盖并发安全、架构质量、用户体验和功能深度四个维度。这些优化项是知识库模块从"功能可用"迈向"生产级质量"的关键一步。

## What Changes

### 并发与基础设施安全（P0 — 生产稳定性）

- **per-base 并发锁机制**：引入 `KnowledgeLockManager` 类似实现，使用 async-mutex 为每个知识库提供互斥锁，防止并发索引/删除/重建导致数据竞争或索引损坏
- **任务队列幂等性**：对 `reindexBase`/`reindexItem`/`addItems` 等操作添加 `idempotencyKey`，防止重复提交导致数据重复
- **启动恢复机制**：应用启动时检测 `status=processing/reading/embedding` 的中断任务，自动恢复或标记失败

### 后端架构完善（P1 — 架构质量）

- **统一类型契约（Zod Schema）**：将前端/后端/共享类型定义统一到 `shared/` 层，使用 Zod 做运行时校验，消除各层独立类型定义的不一致风险
- **服务生命周期管理**：为 KnowledgeStore、IndexStore 等服务添加 `init`/`destroy` 钩子，管理资源释放
- **索引存储实例缓存**：缓存 per-base 的 `KnowledgeIndexStore` 实例，避免每次操作重新创建索引存储连接
- **统一错误码体系**：定义标准错误码枚举，替代自由字符串，前端根据错误码做差异化处理
- **文件路径存储抽象**：统一管理知识库文件路径（source/processed/vector），替代直接路径拼接

### 前端用户体验增强（P1 — 用户感知）

- **批量选择与操作**：知识项列表添加 Checkbox 多选 + 批量删除/重新索引/导出
- **嵌入进度实时显示**：每项知识项独立展示 embedding 进度百分比，而非全局进度条
- **Composer 知识库绑定**：对话输入框添加知识库选择器，对话时自动关联选定知识库
- **聊天知识引用展示**：AI 回复中引用知识库内容时，展示来源标签和可点击跳转

### 前端功能补齐（P2 — 体验提升）

- **虚拟滚动列表**：将 Pagination 分页替换为无限滚动虚拟列表，优化大量数据性能
- **文件拖拽上传**：添加知识项时支持拖拽文件到弹窗区域
- **保存到知识库弹窗**：在聊天/笔记等页面添加"保存到知识库"快捷入口
- **空状态引导页**：无知识库时展示完整引导页，引导用户创建第一个知识库
- **文件处理器选择**：RAG 配置中添加文件处理器（PDF/DOCX 解析引擎）选择

### 搜索与索引增强（P2 — 功能深度）

- **grep 概念搜索**：AI 工具支持按正则表达式搜索知识库内容，用于精确查找
- **组织结构树**：AI 工具返回知识库目录树结构，帮助模型理解文档组织
- **知识库快照读取**：支持读取知识库的索引快照，用于恢复和迁移

## Capabilities

### New Capabilities

- `knowledge-concurrency`: 并发锁、幂等性、启动恢复等基础设施安全能力
- `knowledge-architecture`: 统一类型契约、服务生命周期、索引缓存、错误码体系、路径抽象等架构能力
- `knowledge-ui-advanced`: 批量操作、嵌入进度、Composer 绑定、知识引用等高级用户体验
- `knowledge-features`: 虚拟滚动、拖拽上传、保存到知识库、空状态引导、文件处理器选择等增强功能
- `knowledge-search-advanced`: grep 概念搜索、组织结构树、快照读取等搜索增强

### Modified Capabilities

- `knowledge-base-ui`: 用户界面层需要扩展以支持批量操作、进度实时显示、Composer 绑定等新交互
- `knowledge-base-backend`: 后端服务层需要扩展以支持并发锁、幂等性、生命周期管理等架构升级

## Impact

- **后端**：`src/main/utils/aiRuntime/`、`src/main/utils/nodeServer/`、`src/main/utils/ai/` 下的知识库相关服务文件
- **前端**：`src/renderer/src/features/ai/pages/KnowledgeBase/` 下的组件和 hooks
- **共享层**：`src/renderer/src/typings/`、`src/renderer/src/apis/` 下的类型定义和 API 封装
- **依赖**：可能需要新增 `async-mutex`、`zod` 等依赖包
- **数据**：不涉及数据库 schema 变更，全部为功能增强和架构优化