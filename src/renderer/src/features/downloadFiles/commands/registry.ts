/** 命令处理器 */
export type DownloadCommandHandler = () => void;

/** 活跃命令处理器 */
const handlers = new Map<string, DownloadCommandHandler>();

/**
 * 注册命令处理器
 * @param commandId 命令标识
 * @param handler 处理器
 * @returns 取消注册
 */
export const registerCommandHandler = (
  commandId: string,
  handler: DownloadCommandHandler,
): (() => void) => {
  handlers.set(commandId, handler);
  return () => {
    if (handlers.get(commandId) === handler) {
      handlers.delete(commandId);
    }
  };
};

/**
 * 执行命令
 * @param commandId 命令标识
 * @returns 是否找到并执行
 */
export const executeDownloadCommand = (commandId: string): boolean => {
  const handler = handlers.get(commandId);
  if (!handler) {
    return false;
  }
  handler();
  return true;
};

/**
 * 判断命令是否已注册
 * @param commandId 命令标识
 * @returns 是否已注册
 */
export const hasDownloadCommandHandler = (commandId: string): boolean =>
  handlers.has(commandId);
