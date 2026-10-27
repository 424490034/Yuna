// info panelEntry 测试桩门面：聚合嵌入会话所需的线程/流式契约
export { embeddedChatState as __mockState } from './embeddedChatStore';
export { embeddedChatStreamingStore as streamingStore } from './embeddedChatStore';
export {
  useStreamingChat,
  useStreamingChatControls,
  useStreamingChatSubscription,
  useThreads,
} from './embeddedChatHooks';

// info 平台壳安装桩（测试直接注入 window.yunaShell）
export const installPlatformYunaShell = (): void => undefined;
