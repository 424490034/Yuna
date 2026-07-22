## 1. 并发与基础设施安全（P0）

### 1.1 并发锁机制

- [x] 1.1.1 创建 `KnowledgeLockManager` 类，使用 async-mutex 实现 per-base Mutex
- [x] 1.1.2 在 `ReindexService` 中集成锁机制，确保索引操作互斥
- [x] 1.1.3 在 `KnowledgeWorkflowService` 中集成锁机制，确保删除/重建互斥
- [x] 1.1.4 添加锁超时机制，防止死锁

### 1.2 任务队列幂等性

- [x] 1.2.1 为 `reindexBase`/`reindexItem`/`addItems` 添加 `idempotencyKey` 参数
- [x] 1.2.2 实现幂等性检查逻辑（检查 key 是否已处理）
- [x] 1.2.3 处理完成后记录幂等性 key 到持久化存储

### 1.3 启动恢复机制

- [x] 1.3.1 应用启动时扫描所有知识库的 `status=processing/reading/embedding` 项
- [x] 1.3.2 实现中断任务恢复逻辑（重新索引或标记为 failed）
- [x] 1.3.3 启动恢复完成后通知前端

## 2. 后端架构完善（P1）

### 2.1 统一类型契约（Zod Schema）

- [x] 2.1.1 安装 `zod` 依赖
- [x] 2.1.2 定义 `KnowledgeBaseSchema`、`KnowledgeItemSchema`、`KnowledgeChunkSchema` 等 Zod Schema
- [x] 2.1.3 从 Schema 推导 TypeScript 类型，替换现有独立类型定义
- [x] 2.1.4 在 API 请求/响应层使用 Schema 做运行时校验

### 2.2 服务生命周期管理

- [x] 2.2.1 为 `AIKnowledgeStore` 添加 `init()`/`destroy()` 方法
- [x] 2.2.2 为 `KnowledgeIndexStore` 添加 `open()`/`close()` 方法
- [x] 2.2.3 为 `KnowledgeSearchService` 添加 `init()`/`destroy()` 方法
- [x] 2.2.4 在应用启动/关闭时统一调用生命周期方法

### 2.3 索引存储实例缓存

- [x] 2.3.1 创建 `KnowledgeIndexStoreCache` 类，基于 Map 缓存 per-base 实例
- [x] 2.3.2 实现缓存失效逻辑（知识库删除时清理）
- [x] 2.3.3 替换现有直接创建 `KnowledgeIndexStore` 的调用

### 2.4 统一错误码体系

- [x] 2.4.1 定义 `KnowledgeErrorCode` 标准枚举
- [x] 2.4.2 在所有 API handler 中统一使用错误码
- [x] 2.4.3 前端根据错误码做差异化处理（错误提示/操作阻止）

### 2.5 文件路径存储抽象

- [x] 2.5.1 创建 `KnowledgePathStorage` 类，统一管理 source/processed/vector 路径
- [x] 2.5.2 替换现有直接路径拼接的代码
- [x] 2.5.3 确保路径统一使用 path.join 处理跨平台兼容

## 3. 前端用户体验增强（P1）

### 3.1 批量选择与操作

- [x] 3.1.1 `KnowledgeItemList` 添加 Checkbox 多选列
- [x] 3.1.2 实现全选/取消全选逻辑
- [x] 3.1.3 添加批量操作工具栏（批量删除、重新索引）
- [x] 3.1.4 后端实现批量删除/重新索引 API

### 3.2 嵌入进度实时显示

- [x] 3.2.1 后端索引时通过共享缓存记录进度
- [x] 3.2.2 前端添加轮询或事件机制获取进度更新
- [x] 3.2.3 每项知识项展示独立进度条组件
- [x] 3.2.4 索引完成时自动更新状态标签

### 3.3 Composer 知识库绑定

- [x] 3.3.1 对话 Composer 添加知识库选择器 UI
- [x] 3.3.2 实现 `useChatKnowledgeBaseScope` 状态管理
- [x] 3.3.3 知识库选择影响搜索工具 `applies` 条件
- [x] 3.3.4 对话上下文传递选中的知识库 ID

### 3.4 聊天知识引用展示

- [x] 3.4.1 定义知识引用数据类型（source、title、chunk、score）
- [x] 3.4.2 聊天消息中渲染知识引用标签
- [x] 3.4.3 引用标签支持点击跳转到知识库详情
- [x] 3.4.4 搜索工具返回结果时携带引用元数据

## 4. 前端功能补齐（P2）

### 4.1 虚拟滚动列表

- [x] 4.1.1 评估 `react-window` 或 `@tanstack/react-virtual` 方案
- [x] 4.1.2 将 `KnowledgeItemList` 分页替换为无限滚动虚拟列表
- [x] 4.1.3 实现滚动加载更多逻辑

### 4.2 文件拖拽上传

- [x] 4.2.1 `ItemAddModal` 添加拖拽上传区域
- [x] 4.2.2 实现拖拽文件解析和预览
- [x] 4.2.3 拖拽文件自动触发添加流程

### 4.3 保存到知识库弹窗

- [x] 4.3.1 创建全局 `SaveToKnowledgePopup` 组件
- [x] 4.3.2 在聊天/笔记页面添加入口按钮
- [x] 4.3.3 实现保存到知识库的完整流程（选择 KB → 添加 → 索引）

### 4.4 空状态引导页

- [x] 4.4.1 无知识库时展示完整引导页（含创建入口、功能介绍）
- [x] 4.4.2 无知识项时展示引导添加提示

### 4.5 文件处理器选择

- [x] 4.5.1 RAG 配置中添加 `fileProcessorId` 字段
- [x] 4.5.2 后端注册文件处理器（PDF/DOCX/HTML 解析引擎）
- [x] 4.5.3 前端配置面板添加文件处理器选择下拉

## 5. 搜索与索引增强（P2）

### 5.1 grep 概念搜索

- [x] 5.1.1 `KnowledgeSearchTool` 添加 `grepConcept` 方法
- [x] 5.1.2 支持正则表达式匹配知识项内容
- [x] 5.1.3 返回匹配项的位置信息和上下文

### 5.2 组织结构树

- [x] 5.2.1 `KnowledgeListTool` 添加 `getOrganizationTree` 方法
- [x] 5.2.2 按目录结构组织知识项返回树形结构
- [x] 5.2.3 AI 工具根据树结构理解文档组织

### 5.3 知识库快照读取

- [x] 5.3.1 实现 `KnowledgeSnapshotReader` 读取索引快照
- [x] 5.3.2 支持快照用于恢复和迁移场景
- [x] 5.3.3 快照包含基础配置 + 索引元数据