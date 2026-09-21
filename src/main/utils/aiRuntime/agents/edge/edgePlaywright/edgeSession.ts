// info edgeSession：会话安全配置（browserSession/browserSessionTrust+Permissions，零旧代码）
// info 定位：把证书信任、页面权限、file:// 信任根三大 handler 统一安装到 Electron session 上，
// info 使集成浏览器对自签名证书、敏感权限与本地文件访问具备可控的真实安全策略（非 mock）。

import {
  resolveChromeLikeUserAgent,
  resolveSecChUaPlatform,
  resolveUserAgentBrands,
  serializeSecChUa,
} from '../../../../../../shared/browser/chromeUserAgent';

// info 安全权限分类：仅在显式允许时放行，其余一律拒绝
type EdgePermissionState = 'allow' | 'deny';

// info 权限请求委托 hook（主进程 UI 层接管未决权限决策）
// info @param permission 权限类别
// info @param requestingOrigin 请求方 origin
// info @param callback 异步决策回调（超时/拒绝 false）
export type EdgePermissionRequestHook = (
  permission: string,
  requestingOrigin: string,
  callback: (granted: boolean) => void,
) => void;

// info 权限配置项（供会话外部设置）
export interface EdgeSessionPermissionConfig {
  readonly states: Record<string, EdgePermissionState>;
}

// info 无条件放行的权限白名单：
// info 全屏/指针锁定/键盘锁定/剪贴板写入属浏览器基础体验，不弹询问
const ALWAYS_ALLOWED_PERMISSIONS = new Set<string>([
  'fullscreen',
  'pointerLock',
  'keyboardLock',
  'clipboard-sanitized-write',
]);

// info 创建一个受控会话配置对象：持有证书信任表/权限表/信任根
export class EdgeSessionConfig {
  private readonly trustedCertificates = new Map<string, Map<string, number>>();
  private readonly permissionStates = new Map<string, EdgePermissionState>();
  // info 按站点记忆的权限决策（origin → permission → state；per-origin grants）
  private readonly originPermissions = new Map<string, Map<string, EdgePermissionState>>();
  private readonly certErrors = new Map<string, { certificate: Electron.Certificate; error: string }>();
  private readonly trustRoots = new Set<string>();
  private configured = false;

  // info 未决权限请求委托 hook（UI 层接管时设置；未设置时按 permissionStates 查表决策）
  permissionRequestHook: EdgePermissionRequestHook | undefined;

  // info 管理实际 Electron session 上的三个 handler 的安装
  private sessionRef: Electron.Session | undefined;

  // info 安装全部安全 handler（幂等）
  configure(session: Electron.Session): void {
    this.sessionRef = session;
    if (this.configured) {
      return;
    }
    this.configured = true;

    // info ① 证书校验：记录错误证书并放行用户信任的指纹
    session.setCertificateVerifyProc((request, callback) => {
      const { hostname, errorCode, certificate, verificationResult } = request;
      if (errorCode !== 0) {
        this.certErrors.set(hostname, { certificate, error: verificationResult });
      } else {
        this.certErrors.delete(hostname);
      }
      // info 已被用户显式信任的指纹直接放行
      if (errorCode !== 0 && this.isCertificateTrusted(hostname, certificate.fingerprint)) {
        return callback(0);
      }
      return callback(-3); // info 其余走 Chromium 默认处理
    });

    // info ② 权限请求：白名单放行 → 站点记忆决策 → hook 弹窗 → 默认查表 deny
    session.setPermissionRequestHandler((_webContents, permission, callback, details) => {
      if (ALWAYS_ALLOWED_PERMISSIONS.has(permission)) {
        callback(true);
        return;
      }
      // info 站点已记忆的决策直接放行/拒绝（同站点不再重复弹窗，记忆语义）
      const remembered = this.getOriginPermission(details?.requestingUrl ?? '', permission);
      if (remembered) {
        callback(remembered === 'allow');
        return;
      }
      if (this.permissionRequestHook) {
        const requestingOrigin = details?.requestingUrl
          ? new URL(details.requestingUrl).origin
          : '';
        this.permissionRequestHook(permission, requestingOrigin, callback);
        return;
      }
      callback(this.permissionStates.get(permission) === 'allow');
    });

    // info 权限检查（Blink 前置预检 / permissions.query 同步门）：白名单同样放行
    // info 注意：未决请求期间按「allow」放行预检，让 web API 实际触发 request handler 走异步决策
    session.setPermissionCheckHandler((_webContents, permission, _requestingOrigin, _details) => {
      if (ALWAYS_ALLOWED_PERMISSIONS.has(permission)) {
        return true;
      }
      return this.permissionStates.get(permission) === 'allow';
    });

    // info ④ file:// 信任根拦截：仅放行位于信任根内的本地文件
    session.webRequest.onBeforeRequest((details, callback) => {
      const url = this.normalizeUrl(details.url);
      if (url?.protocol === 'file:' && !this.isTrustedFileUrl(url)) {
        callback({ cancel: true });
        return;
      }
      callback({});
    });

    // info ⑤ UA 伪装：纯 Chrome UA + Sec-CH-UA 客户端提示（去除 Electron 指纹，规避站点风控识别）
    // info 出站 UA 与权威 UA 不一致时跳过注入（设备仿真等自定义 UA 场景由 CDP 元数据接管）
    const chromeUserAgent = resolveChromeLikeUserAgent();
    const secChUaValue = serializeSecChUa(resolveUserAgentBrands());
    const secChUaPlatformValue = `"${resolveSecChUaPlatform()}"`;
    session.setUserAgent(chromeUserAgent);
    session.webRequest.onBeforeSendHeaders((details, callback) => {
      const requestHeaders = { ...details.requestHeaders };
      if (requestHeaders['User-Agent'] === chromeUserAgent && details.url.startsWith('http')) {
        requestHeaders['Sec-CH-UA'] = secChUaValue;
        requestHeaders['Sec-CH-UA-Mobile'] = '?0';
        requestHeaders['Sec-CH-UA-Platform'] = secChUaPlatformValue;
      }
      callback({ requestHeaders });
    });
  }

  // info 显式信任某主机+指纹的证书（过期一周）
  trustCertificate(host: string, fingerprint: string): void {
    let entries = this.trustedCertificates.get(host);
    if (!entries) {
      entries = new Map();
      this.trustedCertificates.set(host, entries);
    }
    entries.set(fingerprint, Date.now() + TRUST_DURATION_MS);
  }

  // info 撤销证书信任
  untrustCertificate(host: string, fingerprint: string): void {
    const entries = this.trustedCertificates.get(host);
    if (entries) {
      entries.delete(fingerprint);
      if (entries.size === 0) {
        this.trustedCertificates.delete(host);
      }
    }
  }

  // info 查询主机指纹是否受信任
  isCertificateTrusted(host: string, fingerprint: string): boolean {
    const expiresAt = this.trustedCertificates.get(host)?.get(fingerprint);
    return expiresAt !== undefined && Date.now() <= expiresAt;
  }

  // info 查询某 URL 的证书错误信息（自签名等）
  getCertificateError(rawUrl: string): EdgeCertificateError | undefined {
    const parsed = this.normalizeUrl(rawUrl);
    if (!parsed || parsed.protocol !== 'https:') {
      return undefined;
    }
    const host = parsed.hostname;
    const known = this.certErrors.get(host);
    if (!known) {
      return undefined;
    }
    return {
      host,
      fingerprint: known.certificate.fingerprint,
      error: known.error,
      url: rawUrl,
      hasTrustedException: this.isCertificateTrusted(host, known.certificate.fingerprint),
      issuerName: known.certificate.issuerName,
      subjectName: known.certificate.subjectName,
      validStart: known.certificate.validStart,
      validExpiry: known.certificate.validExpiry,
    };
  }

  // info 批量设置权限状态（整体替换，含持久化键分层）
  setPermissions(permissionStates: Record<string, EdgePermissionState>): void {
    for (const [permission, state] of Object.entries(permissionStates)) {
      this.permissionStates.set(permission, state);
    }
  }

  // info 记忆某站点某权限的用户决策（origin 为空时忽略；setPermissions per-origin）
  setOriginPermission(origin: string, permission: string, state: EdgePermissionState): void {
    if (!origin) {
      return;
    }
    let entries = this.originPermissions.get(origin);
    if (!entries) {
      entries = new Map();
      this.originPermissions.set(origin, entries);
    }
    entries.set(permission, state);
  }

  // info 查询某站点某权限的记忆决策（未记忆返回 undefined）
  // info @param rawUrl 请求方完整 URL（内部提取 origin；解析失败返回 undefined）
  getOriginPermission(rawUrl: string, permission: string): EdgePermissionState | undefined {
    if (!rawUrl) {
      return undefined;
    }
    try {
      return this.originPermissions.get(new URL(rawUrl).origin)?.get(permission);
    } catch {
      return undefined;
    }
  }

  // info 清空全部站点权限记忆（权限管理「复位」）
  clearOriginPermissions(): void {
    this.originPermissions.clear();
  }

  // info 查询某个权限的当前状态（未配置视为拒绝）
  getPermission(permission: string): EdgePermissionState {
    return this.permissionStates.get(permission) ?? 'deny';
  }

  // info 添加本地文件信任根目录
  addTrustRoot(dirPath: string): void {
    this.trustRoots.add(this.normalizePath(dirPath));
  }

  // info 是否放行某 file URL
  private isTrustedFileUrl(url: URL): boolean {
    if (this.trustRoots.size === 0) {
      return false;
    }
    const pathname = this.normalizePath(url.pathname);
    for (const root of this.trustRoots) {
      if (pathname === root || pathname.startsWith(root + this.sep())) {
        return true;
      }
    }
    return false;
  }

  // info 清空全部安全状态（回收释放用）
  clear(): void {
    this.trustedCertificates.clear();
    this.certErrors.clear();
    this.permissionStates.clear();
    this.originPermissions.clear();
    this.trustRoots.clear();
    this.permissionRequestHook = undefined;
    this.configured = false;
    this.sessionRef = undefined;
  }

  // info 归一化 URL 字符串 → URL 对象（解析失败返回 undefined）
  private normalizeUrl(raw: string): URL | undefined {
    try {
      return new URL(raw);
    } catch {
      return undefined;
    }
  }

  private normalizePath(p: string): string {
    return p.replace(/\\/g, '/').replace(/\/+$/, '');
  }

  private sep(): string {
    return '/';
  }
}

// info 证书错误信息（供 UI/安全提示展示）
export interface EdgeCertificateError {
  readonly host: string;
  readonly fingerprint: string;
  readonly error: string;
  readonly url: string;
  readonly hasTrustedException: boolean;
  readonly issuerName: string;
  readonly subjectName: string;
  readonly validStart: number;
  readonly validExpiry: number;
}

// info 证书信任有效期：一周
const TRUST_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

// info 便捷入口：为指定 session 创建并安装安全配置
// info @param session Electron session
// info @returns 已配置的 EdgeSessionConfig（可继续 trustCertificate/setPermissions/addTrustRoot）
export function configureEdgeSession(session: Electron.Session): EdgeSessionConfig {
  const config = new EdgeSessionConfig();
  config.configure(session);
  return config;
}