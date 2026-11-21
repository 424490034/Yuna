/** 反汇编模块错误码 */
export type DisasmErrorCode =
  | 'unavailable'
  | 'invalid-request'
  | 'invalid-binary'
  | 'database-busy'
  | 'database-closed'
  | 'protocol'
  | 'worker-exited'
  | 'timeout';

/** 反汇编模块基础错误，携带稳定错误码 */
export class DisasmError extends Error {
  /** 稳定错误码 */
  readonly code: DisasmErrorCode;

  constructor(code: DisasmErrorCode, message: string) {
    super(message);
    this.name = 'DisasmError';
    this.code = code;
  }
}

/** 后端不可用：安装缺失、解释器缺失或功能关闭 */
export class DisasmUnavailableError extends DisasmError {
  constructor(message: string) {
    super('unavailable', message);
    this.name = 'DisasmUnavailableError';
  }
}

/** 请求参数非法 */
export class DisasmInvalidRequestError extends DisasmError {
  constructor(message: string) {
    super('invalid-request', message);
    this.name = 'DisasmInvalidRequestError';
  }
}

/** 无法识别的二进制或数据库文件 */
export class DisasmBinaryError extends DisasmError {
  constructor(message: string) {
    super('invalid-binary', message);
    this.name = 'DisasmBinaryError';
  }
}

/** 数据库被占用或引用状态不允许当前操作 */
export class DisasmDatabaseError extends DisasmError {
  constructor(code: 'database-busy' | 'database-closed', message: string) {
    super(code, message);
    this.name = 'DisasmDatabaseError';
  }
}

/** worker 协议帧非法 */
export class DisasmProtocolError extends DisasmError {
  constructor(message: string) {
    super('protocol', message);
    this.name = 'DisasmProtocolError';
  }
}

/** 提取任意异常的可读文本 */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
