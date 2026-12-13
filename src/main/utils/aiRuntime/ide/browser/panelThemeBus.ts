// info 面板主题变更总线：外观设置写入后通知侧栏对话桥重推主题（无外部依赖，避免循环引用）

/** 主题变更监听 */
type PanelThemeListener = () => void;

/** 监听集合 */
const listeners = new Set<PanelThemeListener>();

/**
 * 订阅面板主题变更
 * @param listener 变更回调
 * @returns 取消订阅函数
 */
export function subscribePanelTheme(listener: PanelThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 通知面板主题变更（外观设置写入后调用） */
export function notifyPanelThemeChanged(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // info 单个监听失败不影响其它监听
    }
  }
}
