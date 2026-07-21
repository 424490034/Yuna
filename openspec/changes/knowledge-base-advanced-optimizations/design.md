## Context

知识库模块已完成第一轮功能补齐（URL/笔记来源、向量索引、BM25 搜索、rerank 精排、分块策略、分组管理、恢复、冲突检测），当前代码已进入生产可用状态。然而，在深度对比 Cherry Studio 参考实现后，发现了以下架构性差距：

1. **并发安全缺失**：现有代码无 per-base 锁机制，多操作并发时存在数据竞争风险
2. **架构质量不足**：缺少服务生命周期管理、统一类型契约、错误码体系等基础设施
3. **用户体验待提升**：缺少批量操作、实时进度反馈、Composer 集成等关键交互
4. **功能深度待扩展**：虚拟滚动、拖拽上传、gre p 搜索等功能尚未覆盖

## Goals / Non-Goals

**Goals:**
- 实现 per-base 并发锁，确保索引/删除/重建操作的原子性
- 引入任务队列幂等性，防止重复提交
- 添加启动恢复机制，处理中断任务
- 使用 Zod Schema 统一前端/后端/共享层类型定义
- 为关键服务添加生命周期管理（init/destroy）
- 缓存 KnowledgeIndexStore 实例，避免重复创建
- 实现标准错误码体系
- 抽象文件路径存储管理
- 实现批量操作、嵌入进度实时显示、Composer 绑定、知识引用展示
- 实现虚拟滚动、拖拽上传、保存到知识库弹窗、空状态引导、文件处理器选择
- 实现 grep 概念搜索、组织结构树、快照读取

**Non-Goals:**
- 不涉及数据库 schema 变更
- 不改变现有 API 接口契约
- 不更改已有知识库数据结构
- 不影响现有知识库搜索/索引功能
- 不涉及国际化（i18n）

## Decisions

### D1. 并发锁方案：async-mutex

**选择**：使用 `async-mutex` 库的 `Mutex` 类实现 per-base 锁管理器

**理由**：
- 轻量级，无外部依赖
- 支持 `runExclusive` 模式，自动加锁/解锁
- 与现有 async/await 代码风格一致
- 参考 Cherry Studio 的 `KnowledgeLockManager` 实现

**替代方案**：
- 数据库行级锁：无法跨进程协调
- 自定义锁：增加维护成本
- 队列序列化：不够灵活

### D2. 类型契约方案：Zod Schema

**选择**：使用 Zod 定义共享类型 Schema，前端和后端从同一 Schema 推导类型

**理由**：
- Zod 提供运行时校验 + TypeScript 类型推导
- 前后端共享同一 Schema 保证类型一致
- 支持从 Schema 自动生成 API 文档

**新 Schema 位置**：`src/renderer/src/typings/ai/knowledgeSchema.ts`（或 `src/shared/`）

### D3. 服务生命周期方案：手动管理

**选择**：为 KnowledgeStore、KnowledgeIndexStore、KnowledgeSearchService 等关键服务添加 `init()`/`destroy()` 方法

**理由**：
- 当前项目无 DI 容器基础设施
- 手动管理更轻量，不引入额外依赖
- 在应用启动/关闭时统一调用

**替代方案**：
- `@Injectable` 装饰器：需要 DI 容器，引入复杂度
- 自动注册：需要框架支持

### D4. 索引存储缓存方案：LRU Map

**选择**：使用 `Map<string, KnowledgeIndexStore>` 缓存 per-base 索引实例

**理由**：
- 知识库数量有限（通常 < 100），不会导致内存泄漏
- 避免每次操作重新创建 SQLite 连接
- 简单可靠，无需额外依赖

### D5. 嵌入进度方案：Shared Cache

**选择**：使用 nodeServer 的共享缓存通道，后端实时推送 progress 到前端

**理由**：
- 后端索引时实时更新进度
- 前端通过轮询或事件接收进度更新
- 每项知识项独立记录进度百分比

### D6. 批量操作方案：前端多选 + 后端批量 API

**选择**：知识项列表添加 Checkbox 多选模式，选中后触发批量操作

**理由**：
- 符合用户操作直觉
- 后端复用现有单条操作逻辑，批量遍历执行
- 不需要新增复杂的数据结构

### D7. Composer 知识库绑定方案：Scope 状态

**选择**：在对话 Composer 中添加知识库选择器，通过 `useChatKnowledgeBaseScope` 状态管理

**理由**：
- 与现有对话状态管理解耦
- 知识库选择影响搜索工具的 applies 条件
- 用户可手动切换绑定范围

## Risks / Trade-offs

| 风险 | 影响 | 缓解措施 |
|------|------|---------|
| 并发锁可能引起死锁 | 高 | 使用 `runExclusive` 自动释放锁，设置超时机制 |
| Zod Schema 迁移需要修改多处类型引用 | 中 | 逐步迁移，先新建 Schema 再替换引用 |
| 服务生命周期管理可能遗漏清理 | 中 | 统一在 `app.on('before-quit')` 中调用 destroy |
| 索引缓存可能持有过时连接 | 低 | 知识库删除时主动清除缓存 |
| 批量操作影响性能 | 低 | 限制批量操作上限（如 50 条/次） |
| Composer 绑定增加状态复杂度 | 低 | 使用独立 Context 管理，不侵入现有状态 |