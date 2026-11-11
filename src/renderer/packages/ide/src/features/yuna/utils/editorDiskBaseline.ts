/**
 * 打开编辑器 tab 的磁盘内容基线。
 *
 * 用于区分「用户编辑」与「磁盘被外部/模型改写」：保存前对比磁盘内容与基线，
 * 只有磁盘内容在最近一次加载/保存后发生变化时才提示覆盖。
 */

/** tabId → 最近一次加载或保存时的磁盘内容 */
const baselines = new Map<string, string>();

/** 登记磁盘基线 */
export function setEditorDiskBaseline(tabId: string, content: string): void {
  if (!tabId) {
    return;
  }
  baselines.set(tabId, content);
}

/** 读取磁盘基线（未登记返回 undefined） */
export function getEditorDiskBaseline(tabId: string): string | undefined {
  return baselines.get(tabId);
}

/** 清除磁盘基线（tab 关闭/工作区切换） */
export function clearEditorDiskBaseline(tabId: string): void {
  baselines.delete(tabId);
}

/** 清空全部基线 */
export function clearAllEditorDiskBaselines(): void {
  baselines.clear();
}
