// info Edge AI 侧栏 — yuna AgentChatPanel 薄装配
// info 实现位于 EdgeChatPanel（旧统一流内核数据源 + yuna 面板渲染），
// info 保留 AiSidebar 对外名称以稳定 edge/edgeElectron 两个消费方的 import 路径

export { EdgeChatPanel as AiSidebar } from './EdgeChatPanel';
