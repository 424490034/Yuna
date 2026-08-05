## Wave 1: 修复两个功能缺口（高优先级）

### Task 1.1: 注册 PaintingTool 到 ToolRegistry

- [x] 1.1.1 在 `src/main/utils/aiRuntime/core/tools/builtins/index.ts` 中添加 `import { createGenerateImageToolEntry } from './PaintingTool'`
- [x] 1.1.2 在 `registerBuiltinTools()` 末尾添加 `reg.register(createGenerateImageToolEntry())`
- [x] 1.1.3 验证：运行 `pnpm typecheck` 确认无类型错误

### Task 1.2: 扩展 ToolApplyScope 类型（全局模式 + assistant 兜底）

- [x] 1.2.1 在 `src/main/utils/aiRuntime/core/tools/types.ts` 的 `ToolApplyScope` 接口中添加 `assistant?: { settings?: { enableGenerateImage?: boolean } }` 字段（兼容兜底）
- [x] 1.2.2 扁平 `enableGenerateImage` 字段恢复为运行时主门控（由 buildToolScope 注入）
- [x] 1.2.3 验证：运行 `pnpm typecheck` 确认无类型错误

### Task 1.3: PaintingTool.applies 门控改为全局模式（扁平 + assistant 兜底）

- [x] 1.3.1 在 `src/main/utils/aiRuntime/core/tools/builtins/PaintingTool.ts` 中，将 `applies` 门控改为 `scope.paintingModel && (scope.enableGenerateImage || scope.assistant?.settings?.enableGenerateImage)`
- [x] 1.3.2 验证：运行 `pnpm typecheck` 确认无类型错误

### Task 1.4: 修复 useAssistant 适配器（保留结构，兼容全局模式）

- [x] 1.4.1 在 `AssistantContext.settings` 类型中添加 `enableGenerateImage: boolean` 字段
- [x] 1.4.2 在 `useAssistant` 返回值中设置 `settings.enableGenerateImage` 的默认值（`false`）
- [x] 1.4.3 实现 `updateAssistantSettings`：调用后端 `AIControlEdit` 路由持久化 `assistant.settings` 的子集
- [x] 1.4.4 添加 `updateAssistant` 方法：接受完整 DTO（`{ name, settings, modelId, ... }`），更新任意字段
- [x] 1.4.5 验证：运行 `pnpm lint` 和 `pnpm typecheck` 确认无错误

### Task 1.5: 实现 generateImageTool toggle 逻辑（全局模式 usePreference）

- [x] 1.5.1 在 `GenerateImageToolRuntime` 中创建 `useGenerateImageToolController` hook（Headless 组件模式）
- [x] 1.5.2 接入 `usePreference('enableGenerateImage')` 读取全局开关真实状态
- [x] 1.5.3 接入 `usePreference('imageModelId')` 获取绘画模型配置
- [x] 1.5.4 实现 `enabled` / `isDisabled` / `disabledReason` 状态计算逻辑
- [x] 1.5.5 实现 `action` 回调调用 `setEnableGenerateImage(!enabled)` 持久化
- [x] 1.5.6 通过 `useEffect` + `launcher.registerLaunchers()` 注册启动器
- [x] 1.5.7 验证：运行 `pnpm lint` 和 `pnpm typecheck` 确认无错误

### Task 1.6: 修复 usePreference 请求方法（GET → POST）

- [x] 1.6.1 在 `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/usePreference.ts` 中，将 `AIControlQuery` 的 `method` 从 `'get'` 改为 `'post'`
- [x] 1.6.2 原因：nodeServer 路由默认仅注册 POST，`NeedCustomPostRequestUrl` 未包含 AIControlQuery，GET 请求恒失败导致配置读取落空
- [x] 1.6.3 验证：运行 `pnpm lint` 确认无错误

## Wave 2: 实现 TODO 功能（中优先级）

### Task 2.1: 实现 V2ChatContent 助手切换逻辑

- [x] 2.1.1 在 `V2ChatContent/index.tsx` 中接入 `useAgent` / `useUpdateAgent` adapter hook
- [x] 2.1.2 实现 `handleDraftAssistantChange` 回调：调用 `updateAgent(assistantId)` 切换助手
- [x] 2.1.3 处理 `assistantId` 为 null 的边界情况（跳过切换）
- [x] 2.1.4 验证：运行 `pnpm lint` 和 `pnpm typecheck` 确认无错误

### Task 2.2: 实现 ComposerToolRuntime Provider 集成

- [x] 2.2.1 在 `ComposerToolRuntime.tsx` 中接入 `useProviders` adapter hook
- [x] 2.2.2 替换占位 `useProvider` 实现为真实 provider 查找逻辑（通过 `model.providerId` 匹配）
- [x] 2.2.3 将 `provider` 注入到 `ToolRenderContext`，传递给工具的条件回调
- [x] 2.2.4 验证：运行 `pnpm lint` 和 `pnpm typecheck` 确认无错误

## Wave 3: 后端 scope 注入（修复运行时门控恒 false）

### Task 3.1: AiRuntimeCore 构建真实 ToolScope

- [x] 3.1.1 在 `src/main/utils/aiRuntime/core/AiRuntimeCore.ts` 中新增 `buildToolScope()` 私有方法，从 `AIControlModel.query()` 读取 `imageModelId`（→ paintingModel）和 `enableGenerateImage`
- [x] 3.1.2 将 `streamChat` / `generate` 中 `createToolAdapter` 的 scope 参数从 `undefined` 替换为 `this.buildToolScope()`
- [x] 3.1.3 在 `src/main/utils/nodeServer/types/ai/controlType.ts` 的 `AIControl` 中添加 `enableGenerateImage?: boolean` 字段
- [x] 3.1.4 验证：`PaintingTool.test.ts` + aiRuntime tools 全量测试通过

## Wave 4: 集成验证（高优先级）

### Task 4.1: 集成验证

- [x] 4.1.1 运行 `pnpm lint`（指定修改文件）确认无 lint 错误
- [x] 4.1.2 运行 `pnpm typecheck` 确认修改文件无类型错误（全量被预存 TOTP 错误阻断）
- [x] 4.1.3 运行 jest 确认 aiRuntime tools 测试 75/75 通过
- [x] 4.1.4 验证 generateImageTool 在 Inputbar 工具栏中的状态联动（全局模式：toggle 读写 AIControl.enableGenerateImage）
- [x] 4.1.5 验证图片生成请求从前端到后端的完整链路：toggle → AIControlEdit → AIControlModel → buildToolScope → PaintingTool.applies → generateImageFromPrompt
- [x] 4.1.6 检查无孤儿功能（未使用的导出/组件）
