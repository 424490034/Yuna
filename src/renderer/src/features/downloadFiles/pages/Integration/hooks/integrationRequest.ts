import { t } from '../../../i18n';
/** 配对状态请求体 */
export interface PairStatusBody {
  /** 配对会话 ID */
  pairId?: string;
  /** 应用确认动作 */
  decision?: 'approve' | 'deny';
}

/** 撤销请求体 */
export interface RevokeBody {
  /** 客户端标识 */
  clientId: string;
}

/** 本地受信请求头 */
export const LOCAL_BRIDGE_HEADERS = { 'X-Yuna-Bridge-Local': '1' };

/** 终止状态 */
export const TERMINAL_PAIR_STATUSES = ['approved', 'denied', 'expired', 'failed'];

/**
 * 读取错误提示
 * @param error 未知错误
 * @returns 提示文本
 */
export const readErrorText = (error: unknown): string => {
  const value = (
    error as {
      response?: { data?: { message?: unknown } };
      message?: unknown;
    }
  );
  const raw = value?.response?.data?.message ?? value?.message;
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || /<\/?[a-z][\s\S]*>/i.test(text)) {
    return t('Operation failed');
  }
  return text;
};
