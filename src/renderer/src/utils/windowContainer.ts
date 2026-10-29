// info 窗口容器挂载器 — Modal/Popconfirm 浮层 getContainer 专用
// info 多窗口同渲染进程下浮层必须挂当前窗口容器，避免被其他窗口遮挡

/** 获取乐享AI 窗口容器（wnapp.icon + 'App'；未挂载时回落 body 保证 antd 挂载点非空） */
export const getAiWindowContainer = (): HTMLElement =>
  document.getElementById('aiAgentApp') ?? document.body;
