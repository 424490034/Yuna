// info 配置项设置错误分类
// info 优先按错误消息识别 command_ack / config_update_in_progress / config_not_observed，再按 code 识别 confirmation_timeout

// info 配置设置错误分类
export type AcpConfigSetErrorKind =
  | 'command_ack'
  | 'confirmation_timeout'
  | 'config_update_in_progress'
  | 'config_not_observed'
  | 'unknown';

// info 分类结构
export interface ClassifiedConfigError {
  // info 分类
  kind: AcpConfigSetErrorKind;
}

// info 读取错误消息（Error.message / 字符串 / 普通对象 message 字段）
function readMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') {
      return message;
    }
  }
  return '';
}

// info 读取错误码（对象 code）
function readCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return '';
}

// info 分类配置设置错误
export function classifyConfigSetError(error: unknown): ClassifiedConfigError {
  const message = readMessage(error);
  if (message.includes('command_ack')) {
    return { kind: 'command_ack' };
  }
  if (message.includes('config_update_in_progress')) {
    return { kind: 'config_update_in_progress' };
  }
  if (message.includes('config_not_observed')) {
    return { kind: 'config_not_observed' };
  }
  if (readCode(error) === 'confirmation_timeout') {
    return { kind: 'confirmation_timeout' };
  }
  return { kind: 'unknown' };
}
