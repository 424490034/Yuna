// info 扩展重载待生效状态：文件已更新但运行中的扩展尚未重载（用于状态展示与下次空闲重试）

/** 是否存在待生效的扩展重载 */
let pending = false;

/** 设置待生效标记 */
export function setBrowserRelayReloadPending(value: boolean): void {
  pending = value;
}

/** 读取待生效标记 */
export function isBrowserRelayReloadPending(): boolean {
  return pending;
}

/** 清除待生效标记（重载已送达或状态已一致） */
export function resetBrowserRelayReloadPending(): void {
  pending = false;
}
