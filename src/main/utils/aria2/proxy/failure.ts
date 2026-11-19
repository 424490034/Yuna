import { maskProxyCredentialsInText } from './serializers';

/** 代理失败类型 */
export type ProxyFailureKind =
  | 'auth'
  | 'connection'
  | 'dns'
  | 'timeout'
  | 'tunnel'
  | 'pac'
  | 'unknown';

/** 代理失败分类结果 */
export interface ProxyFailureInfo {
  /** 失败类型 */
  kind: ProxyFailureKind;
  /** 是否可恢复 */
  recoverable: boolean;
  /** 恢复建议 */
  hint: string;
}

/** 失败类型中文标签 */
const KIND_LABELS: Record<ProxyFailureKind, string> = {
  auth: '认证失败',
  connection: '连接失败',
  dns: '域名解析失败',
  timeout: '连接超时',
  tunnel: '隧道失败',
  pac: 'PAC 不可用',
  unknown: '未知错误',
};

/** 各类型恢复建议 */
const KIND_HINTS: Record<ProxyFailureKind, string> = {
  auth: '核对代理用户名与密码后重新保存，或关闭代理改用直连再重试任务。',
  connection: '确认代理主机与端口可访问后重新保存，或改用直连再重试任务。',
  dns: '确认代理主机名可解析后重新保存，或改用直连再重试任务。',
  timeout: '检查代理与目标网络连通性后重新保存，或改用直连再重试任务。',
  tunnel: '确认代理允许 CONNECT 隧道后重新保存，或改用直连再重试任务。',
  pac: 'PAC 无法解析时请改用固定 HTTP/HTTPS 代理或直连，然后重试任务。',
  unknown: '检查代理地址、端口与认证后重新保存，或改用直连再重试任务。',
};

/**
 * 分类代理失败原因
 * @param message 失败文本
 * @returns 分类结果
 */
export const classifyProxyFailure = (message: string): ProxyFailureInfo => {
  const text = String(message ?? '').toLowerCase();
  let kind: ProxyFailureKind = 'unknown';
  if (/pac|自动配置/.test(text)) {
    kind = 'pac';
  } else if (/407|authenticat|unauthorized|用户名|密码|认证/.test(text)) {
    kind = 'auth';
  } else if (/dns|resolve|enotfound|解析/.test(text)) {
    kind = 'dns';
  } else if (/timeout|timed out|超时/.test(text)) {
    kind = 'timeout';
  } else if (/connect|tunnel|隧道|econnrefused|refused|不可达|无法连接/.test(text)) {
    kind = 'tunnel';
  }
  return { kind, recoverable: true, hint: KIND_HINTS[kind] };
};

/**
 * 构造脱敏后的代理失败原因
 * @param reason 原始原因
 * @returns 可展示原因
 */
export const formatProxyFailureReason = (reason: string): string => {
  const info = classifyProxyFailure(reason);
  const safe = maskProxyCredentialsInText(String(reason ?? '')).slice(0, 300);
  return `代理应用失败（${KIND_LABELS[info.kind]}）：${safe}；已回退到上次可用设置或直连。${info.hint}`;
};
