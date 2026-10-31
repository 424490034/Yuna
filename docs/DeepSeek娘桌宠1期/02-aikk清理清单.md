# 02 - aikk 清理清单

> 原则：aikk 全链路删除；仅保留「桌宠窗口壳」「精灵球组件库」两类资产并解除其 aiKK 依赖。

## 1. 后端删除（整目录）

| 路径 | 内容 |
| --- | --- |
| `src/main/utils/aiKK/` | services×14、stores×3、types×10、utils×5、index、README、IMPLEMENTATION-PLAN |
| `src/main/utils/nodeServer/server/ai/aiKK/` | 路由 handler×50+、services、generators、__tests__×4 |
| `src/main/utils/nodeServer/types/ai/aikkTypes.ts` | AIKKConfig / DEFAULT_AIKK_CONFIG 等 |
| `src/main/utils/nodeServer/types/ai/aikkVoiceTypes.ts` | AIKKVoiceConfig 等 |
| `assets/kkSkills/` | aikk skills 部署产物模板（从未启用） |

## 2. 后端修改

| 文件 | 修改 |
| --- | --- |
| `src/main/utils/nodeServer/router/ai/basics.ts` | 删除 `import * as AIKKFunc` 与 45 条 aiKK 路由映射 |
| `src/main/utils/nodeServer/consts/router.ts` | 删除 `AIKK*` URL 枚举 44 项；新增 `PetDesktop*` 5 项 |
| `src/main/preload.ts` | 删除 `AIKK_EVENT_CHANNELS`、`isAIKKEventChannel`、`aiKK.onEvent` 暴露 |
| `src/main/utils/openclaw/gateway/manager.ts` | 删除 DeployService 引用与启动时 aiKK skills 部署块 |
| `src/main/utils/openclaw/utils/agent-config.ts` | 清理注释中的 aiKK 复用表述 |
| `src/main/utils/nodeServer/mainWindow.ts` | 删除 ConfigService/resolveAiKKWorkspaceDir 依赖，工作区解析改为兜底主目录 |
| `src/main/config/config.ts` | 删除 `AI_KK_SKILLS_PATH` |
| `src/main/utils/nodeServer/consts/__tests__/traceDecommission.test.ts` | 保留页签清单中移除 AIKKSettings.tsx 条目 |

## 3. 前端删除

| 路径 | 内容 |
| --- | --- |
| `src/renderer/src/features/settings/pages/AIKKConfig/` | 配置页 6 文件 |
| `src/renderer/src/features/ai/pages/TraceSettings/components/AIKK/` | AIKKSettings、部署向导、诊断面板等 16 文件 |
| `src/renderer/src/features/ai/pages/TraceSettings/hooks/useAIKKSetupWizard.ts` | 向导 hook |
| `src/renderer/src/features/ai/pages/TraceSettings/types/aikkSetupWizard.ts` | 向导类型 |
| `src/renderer/src/apis/ai/aiKK.ts` | aikk API 封装全量 |
| `src/renderer/src/features/kkDesktop/components/KKOrb.tsx` | 窗口内旧精灵球（wallpaper 库中 KKOrb 保留） |
| `src/renderer/src/features/kkDesktop/components/KKToolbar.tsx` | 旧工具栏 |
| `src/renderer/src/features/kkDesktop/components/KKDesktopInputBar.tsx` | 旧输入条 |
| `src/renderer/src/features/kkDesktop/hooks/`（5 个） | useAIKKDesktopEvents / useKKDesktopChat / useKKVoiceInput / useKKVoiceOutputToggle / useKKVoiceEndpointGate |
| `src/renderer/src/features/kkDesktop/utils/voiceInput.ts` | 语音输入工具 |
| `src/renderer/src/features/wallpaper/components/kk/hooks/useAikkListener.ts` | aikk IPC 订阅 |

## 4. 前端修改

| 文件 | 修改 |
| --- | --- |
| `features/settings/pages/index.tsx` | 移除 AIKKConfig 导入与菜单映射 |
| `consts/settingsData/SettingsMenuKeys.ts`、`Apps.ts` | 移除 AIKKConfig 菜单项 |
| `features/ai/pages/TraceSettings/index.tsx` | 移除 AIKKSettings 引用 |
| `ControlCenterPopup/`（types、useQuickSettingsModels、AIKKControlTile、ControlCenterQuickSettings） | 删除 AIKKControlTileModel/AIKKControlTile，新增 PetTile（无门禁开关） |
| `themes/macos/hooks/useMacContextAction.ts` | 删除 6 个 aikk API hooks 与 KKOrbVoice*/Screenshot/ChatReset/VoiceCache* 动作分支 |
| `RecordingPopup/hooks/useRecordingPopupState.ts` | 删除录音会话 acquire/release/renew 协调（本地计时恢复） |
| `wallpaper/components/kk/hooks/index.ts`、`components/KKOrb.tsx`、`index.tsx` | 剥离 aikk 通信依赖，KKOrb 退化为本地交互 |
| `renderer/browserMock.ts`、`renderer/preload.d.ts` | 删除 aiKK 频道声明 |
| `features/kkDesktop/index.tsx`、`types.ts`、`styles.ts` | 重写为 WhalePet 组装页 |

## 5. 新增（一期）

| 路径 | 内容 |
| --- | --- |
| `src/main/utils/nodeServer/server/ai/petDesktop/` | status/open/show/hide/boundsSet 5 个 handler |
| `NodeIPCServerUrl.PetDesktop*` | 5 个 URL 枚举 |
| `src/renderer/src/apis/ai/petDesktop.ts` | 渲染侧 API 封装 |
| `ControlCenterPopup/components/PetTile.tsx` + `hooks/usePetControlTile.ts` | 桌宠开关磁贴 |
| `features/kkDesktop/components/WhalePet/` | DeepSeek 娘桌宠组件树 |
| `features/kkDesktop/assets/animations/*.webm` | 46+ 动画资源 |
