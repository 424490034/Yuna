// info IPC 基础错误类
// info 与 cherry-studio 的 src/shared/ipc/errors/IpcError.ts 对齐
// info 定义 IPC 通信中的结构化错误类型

// info IPC 错误码类型
export type IpcErrorCode = string & { readonly __brand: 'IpcErrorCode' };

// info IPC 错误类
export class IpcError extends Error {
  // info 错误码
  code: IpcErrorCode;
  // info 附加数据
  data?: unknown;

  constructor(code: IpcErrorCode, message?: string, data?: unknown) {
    super(message ?? code);
    this.name = 'IpcError';
    this.code = code;
    this.data = data;
  }
}

// info 创建 IPC 错误
export function createIpcError(code: IpcErrorCode, message?: string, data?: unknown): IpcError {
  return new IpcError(code, message, data);
}

// info 判断是否为 IPC 错误
export function isIpcError(error: unknown): error is IpcError {
  return error instanceof IpcError;
}