/** 手机遥控器续期提前量 */
export const RENEW_BEFORE_EXPIRE_MS = 10 * 60 * 1000;

/** 连接码格式 */
export const CONNECTION_CODE_PATTERN = /^\d{6}$/;

/** 从 URL 读取连接码 */
export const getConnectionCodeFromUrl = () => {
  const hashValue = window.location.hash.replace(/^#/, '');
  const hashParams = new URLSearchParams(hashValue);
  const searchParams = new URLSearchParams(window.location.search);
  return hashParams.get('connectionCode') ?? searchParams.get('connectionCode') ?? undefined;
};

/** 清理 URL 中已消费的连接码 */
export const clearConnectionCodeUrl = () => {
  const searchParams = new URLSearchParams(window.location.search);
  searchParams.delete('connectionCode');
  const nextSearch = searchParams.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
  window.history.replaceState(null, document.title, nextUrl);
};

/** 判断请求是否为会话失效 */
export const isRemoteSessionExpiredError = (error: unknown) => {
  const errorInfo = error as { response?: { status?: number } };
  return errorInfo.response?.status === 401 || errorInfo.response?.status === 410;
};

/** 判断是否为续期次数耗尽 */
export const isRenewLimitReached = (errorCode?: string) => errorCode === 'TOKEN_RENEW_LIMIT_REACHED';
