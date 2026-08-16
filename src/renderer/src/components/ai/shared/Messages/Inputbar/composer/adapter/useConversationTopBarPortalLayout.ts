// info 顶栏 portal 布局适配器
// info 本项目未启用对话顶栏容器（无 getTopBarContainer 目标），
// info 控件始终使用默认内联布局，故 available 恒为 false、iconOnly 恒为 false
// info 保留该接口是为了对齐 ChatComposer/AgentComposer 中来自原版的顶栏布局分支
export function useConversationTopBarPortalLayout(): { available: boolean; iconOnly: boolean } {
  return { available: false, iconOnly: false };
}
