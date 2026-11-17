/**
 * aria2 错误详情脱敏
 */

/** 技术详情最大长度 */
const MAX_DETAIL_LENGTH = 300;

/**
 * 清洗技术详情，避免泄露凭据与本机用户信息
 * @param message 原始错误文案
 * @returns 脱敏并截断后的详情
 */
export const sanitizeErrorDetail = (message: string): string => {
  const normalized = message
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) {
    return '';
  }
  const sanitized = normalized
    .replace(/(\bhttps?:\/\/)[^/\s@]+@/gi, '$1***@')
    .replace(/\b(bearer\s+)[a-z0-9._~+/=-]{8,}/gi, '$1***')
    .replace(
      /([?&#](?:token|access_token|auth|authorization|signature|sig|key|api_key|secret|password|passwd|expires|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^&\s#]+/gi,
      '$1***',
    )
    .replace(
      /\b(x-api-key|private-token|x-auth-token)\s*:\s*[^\s,;]+/gi,
      '$1: ***',
    )
    .replace(/([a-z]:\\users\\)[^\\\s]+/gi, '$1***')
    .replace(/(\/home\/)[^/\s]+/gi, '$1***');
  return sanitized.slice(0, MAX_DETAIL_LENGTH);
};
