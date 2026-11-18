/** 托盘速度文本 */
let traySpeedText = '';

/** 托盘速度更新回调 */
let speedSink: ((text: string) => void) | null = null;

/** 注册托盘速度更新回调 */
export const registerTraySpeedSink = (
  sink: ((text: string) => void) | null,
) => {
  speedSink = sink;
};

/** 读取当前托盘速度文本 */
export const getTraySpeedText = (): string => traySpeedText;

/** 更新托盘速度文本并通知托盘 */
export const setTraySpeedText = (text: string) => {
  traySpeedText = text;
  speedSink?.(text);
};
