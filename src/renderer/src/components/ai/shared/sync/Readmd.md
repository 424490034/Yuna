### 1. 该同步模块是"云端远程同步"基础设施，但当前产品未使用

这个模块提供了完整的远程同步能力：

模块 设计用途 通信方式 useDraftSync.ts 草稿远程同步 SyncApiClient → HTTP API useInputHistorySync.ts 输入历史远程同步 SyncApiClient → HTTP API useToolbarConfigSync.ts 工具栏配置远程同步 SyncApiClient → HTTP API useMessageEditSync.ts 消息编辑远程同步 SyncApiClient → HTTP API useSyncOrchestrator.ts 多域统一编排器 组合上述 hooks apiClient.ts HTTP API 客户端 请求后端接口 encryption.ts 传输加密 加密数据 SyncConflictResolver.tsx 冲突解决 UI 冲突展示 SyncStatusIndicator.tsx 同步状态 UI 状态展示

它本质上是一个 pre-built infrastructure ，为未来多端云同步场景准备的，但目前没有被任何业务代码引用。

### 2. 实际代码使用的是 localStorage 本地缓存

实际生效的代码路径：

功能 实际使用的实现 存储方式 草稿缓存 ChatComposer.tsx → chatDraftCache.ts → Storage localStorage 输入历史 ChatComposer.tsx → useInputHistory.ts → Storage localStorage 工具栏配置 通过 preferences/local state 管理 本地 消息编辑 内存状态 + 本地缓存 内存/localStorage

我在 ChatComposer.tsx 中确认：它导入的是 useInputHistory （来自 ../useInputHistory.ts ，基于 Storage ），而不是 useInputHistorySync （来自 sync/ 模块）。

### 3. 没有任何外部代码引用 sync 模块

通过全局搜索确认，所有对 sync 模块 hooks（ useSyncOrchestrator 、 useDraftSync 、 useInputHistorySync 、 useToolbarConfigSync 、 useMessageEditSync ）的引用均来自：

- sync 模块内部的自我引用（ index.ts 导出）
- 测试文件（ **tests**/ 目录下）
  ChatComposer.tsx 第 80 行证实了这一点：

### 4. Cherry-studio 同样使用本地缓存，没有远程同步

cherry-studio 的做法完全相同：

功能 cherry-studio 实现 存储方式 草稿缓存 chatDraftCache.ts → cacheService.setCasual 本地 Cache 输入历史 useInputHistory.ts → usePersistCache('ui.composer.input_history') 本地 PersistCache 序列化工具 composerDraft.ts 纯函数，无 IO

Cherry-studio 也没有任何远程同步机制，所有数据都是本地持久化。

### 5. 后端同步服务已经实现但前端未对接

后端 server 层已经实现了对应的同步端点：

- draftCache.ts 、 inputHistory.ts 、 toolbarConfig.ts 、 messageEdit.ts 、 syncManager.ts
  但这些端点的前端调用者（sync 模块）没有被接入到实际业务流中。

### 总结

问题 说明 sync 模块的性质 远程云同步基础设施 （API 客户端 + 冲突解决 + 加密 + 编排器） 为什么不启用 当前产品阶段不需要远程同步，所有数据走 localStorage 本地缓存 实际使用什么 useInputHistory.ts + chatDraftCache.ts + Storage （与 cherry-studio 一致） 谁在引用 sync 模块 无人引用 （仅模块内部自我引用和测试文件） 后端是否实现 后端同步端点已实现，但前端未对接

结论 ： sync/ 目录是 预构建的云端同步基础设施 ，为未来多端同步场景预留。当前阶段产品采用与 cherry-studio 一致的 本地缓存方案 （localStorage），因此该模块未被启用。如果要启用，需要：

1. 将 ChatComposer.tsx 等组件中的 useInputHistory 替换为 sync 模块的对应 hooks
