// info panelEntry 测试桩门面：聚合嵌入会话所需的线程/流式契约
export { embeddedChatState as __mockState } from './embeddedChatStore';

// info 真实消息片段转换（面板内联编辑重发入口复用）
const composerSegmentsUtils = jest.requireActual<{
  userMessageToSegments: (content: string) => Array<{ id: string; kind: string; text?: string }>;
}>('../../../../../../packages/ide/src/features/yuna/utils/composerSegments');
// info 真实 parts 还原器（保留文件/图片片段）
const messagePartsUtils = jest.requireActual<{
  partsToSegments: (parts: ReadonlyArray<{ kind: string }>) => Array<{ id: string; kind: string }>;
}>('../../../../../../packages/ide/src/features/yuna/utils/messageParts');

// info 面板入口附加导出（真实片段转换）
export const userMessageToSegments = composerSegmentsUtils.userMessageToSegments;
// info 面板入口附加导出（真实 parts 还原）
export const partsToSegments = messagePartsUtils.partsToSegments;
export { embeddedChatStreamingStore as streamingStore } from './embeddedChatStore';
export {
  useStreamingChat,
  useStreamingChatControls,
  useStreamingChatSubscription,
  useThreads,
} from './embeddedChatHooks';

// info 平台壳安装桩（测试直接注入 window.yunaShell）
export const installPlatformYunaShell = (): void => undefined;
