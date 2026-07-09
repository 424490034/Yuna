import { exec } from 'child_process';
import { session } from 'electron';
import { aria2Logger } from '../../logger';

/** 系统代理检测结果 */
export type SystemProxyInfo = {
  /** Aria2兼容的代理URL (如 http://127.0.0.1:10809 或 socks5://127.0.0.1:10808) */
  proxyUrl: string;
};

/** Windows注册表Internet Settings键路径 */
const WINDOWS_INTERNET_SETTINGS_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';

/** 代理监控检测间隔 (30秒) */
const PROXY_CHECK_INTERVAL = 30 * 1000;

/**
 * 系统代理检测器
 * 负责自动检测操作系统代理设置，支持v2rayN、Clash等工具配置的系统代理
 * 采用双策略检测：优先使用Electron会话API（支持PAC），回退到注册表直读（更直接）
 * 检测结果可转换为Aria2兼容的all-proxy参数格式
 */
export default class SystemProxyDetector {
  /** 上次检测到的代理URL，用于判断代理是否发生变化 */
  private lastProxyUrl: string | null = null;

  /**
   * 执行系统代理检测
   * 按优先级尝试多种检测策略：Electron会话API → Windows注册表直读
   * @returns 系统代理信息，未检测到代理时返回null
   */
  async detect(): Promise<SystemProxyInfo | null> {
    try {
      // 策略一：通过Electron会话API检测（支持PAC自动配置，跨平台）
      const sessionProxy = await this.detectViaElectronSession();
      if (sessionProxy) {
        this.lastProxyUrl = sessionProxy.proxyUrl;
        return sessionProxy;
      }

      // 策略二：通过Windows注册表直读检测（更直接可靠，v2rayN常用方式）
      const registryProxy = await this.detectViaWindowsRegistry();
      if (registryProxy) {
        this.lastProxyUrl = registryProxy.proxyUrl;
        return registryProxy;
      }

      // 两种策略均未检测到代理
      this.lastProxyUrl = null;
      return null;
    } catch (err) {
      aria2Logger.warn(
        '[Yuan-Aria2] detect system proxy failed:',
        (err as Error).message,
      );
      return null;
    }
  }

  /**
   * 通过Electron会话API检测系统代理
   * 利用Chromium的代理解析能力，支持PAC自动配置文件和系统代理设置
   * 会强制刷新代理配置缓存以确保获取最新状态
   * @returns 代理信息，未检测到代理时返回null
   */
  private async detectViaElectronSession(): Promise<SystemProxyInfo | null> {
    try {
      // 强制刷新代理配置缓存，确保获取最新代理设置
      await session.defaultSession.forceReloadProxyConfig();

      // 使用多个测试URL确保覆盖不同协议的代理检测
      const testUrls = ['https://github.com', 'http://github.com'];
      for (const url of testUrls) {
        const proxyString = await session.defaultSession.resolveProxy(url);
        const proxyUrl = this.parseElectronProxyString(proxyString);
        if (proxyUrl) {
          aria2Logger.info(
            '[Yuan-Aria2] detected system proxy via Electron session:',
            proxyUrl,
          );
          return { proxyUrl };
        }
      }

      return null;
    } catch (err) {
      aria2Logger.info(
        '[Yuan-Aria2] Electron session proxy detection skipped:',
        (err as Error).message,
      );
      return null;
    }
  }

  /**
   * 解析Electron会话API返回的代理字符串
   * 支持格式: "DIRECT" | "PROXY host:port" | "SOCKS5 host:port" | 混合格式
   * Electron返回格式参考: https://www.electronjs.org/docs/api/session#sessresolveproxyurl
   * @param proxyString Electron resolveProxy返回的代理字符串
   * @returns Aria2兼容的代理URL，无代理时返回null
   */
  private parseElectronProxyString(proxyString: string): string | null {
    if (!proxyString || proxyString.trim() === 'DIRECT') {
      return null;
    }

    // Electron可能返回多个代理规则，用分号分隔，取第一个有效的
    const rules = proxyString.split(';');
    for (const rule of rules) {
      const trimmedRule = rule.trim();
      if (!trimmedRule || trimmedRule === 'DIRECT') {
        continue;
      }

      // 格式: "PROXY 127.0.0.1:10809" 或 "SOCKS5 127.0.0.1:10808"
      const spaceIndex = trimmedRule.indexOf(' ');
      if (spaceIndex === -1) {
        continue;
      }

      const type = trimmedRule.substring(0, spaceIndex).toUpperCase();
      const address = trimmedRule.substring(spaceIndex + 1).trim();

      if (!address) {
        continue;
      }

      switch (type) {
        case 'PROXY':
          return `http://${address}`;
        case 'SOCKS5':
          return `socks5://${address}`;
        case 'SOCKS4':
          // SOCKS4协议降级为HTTP代理使用，避免协议不兼容
          return `http://${address}`;
        case 'SOCKS':
          return `socks5://${address}`;
        default:
          break;
      }
    }

    return null;
  }

  /**
   * 通过Windows注册表检测系统代理
   * 直接读取Internet Settings注册表项，一次性获取ProxyEnable和ProxyServer值
   * 这是v2rayN、Clash等工具设置系统代理的常用方式
   * @returns 代理信息，未启用代理时返回null
   */
  private async detectViaWindowsRegistry(): Promise<SystemProxyInfo | null> {
    try {
      // 一次性查询注册表键下所有值，避免多次创建子进程
      const output = await this.queryRegistryKey(WINDOWS_INTERNET_SETTINGS_KEY);
      if (!output) {
        return null;
      }

      // 解析ProxyEnable值
      const proxyEnabled = this.parseRegistryDword(output, 'ProxyEnable');
      if (proxyEnabled !== 1) {
        return null;
      }

      // 解析ProxyServer值
      const proxyServer = this.parseRegistryString(output, 'ProxyServer');
      if (!proxyServer) {
        return null;
      }

      // 解析代理字符串为Aria2兼容格式
      const proxyUrl = this.parseWindowsProxyString(proxyServer);
      if (!proxyUrl) {
        return null;
      }

      aria2Logger.info(
        '[Yuan-Aria2] detected system proxy via Windows registry:',
        proxyUrl,
      );
      return { proxyUrl };
    } catch (err) {
      aria2Logger.info(
        '[Yuan-Aria2] Windows registry proxy detection skipped:',
        (err as Error).message,
      );
      return null;
    }
  }

  /**
   * 执行Windows注册表键查询命令
   * 一次查询指定键下的所有值，避免多次子进程创建的开销
   * 注意：key参数必须为硬编码常量，不可接受外部输入以防止命令注入
   * @param key 注册表键路径
   * @returns 注册表命令输出，查询失败返回null
   */
  private queryRegistryKey(key: string): Promise<string | null> {
    return new Promise((resolve) => {
      // 不指定/v参数，一次获取该键下所有值
      const command = `reg query "${key}"`;
      exec(
        command,
        { encoding: 'utf8', timeout: 5000, windowsHide: true },
        (error, stdout) => {
          if (error) {
            resolve(null);
            return;
          }
          resolve(stdout);
        },
      );
    });
  }

  /**
   * 从注册表输出中解析指定名称的DWORD类型值
   * @param output reg query命令的原始输出
   * @param valueName 要查找的值名称
   * @returns 解析后的数值，解析失败返回null
   */
  private parseRegistryDword(output: string, valueName: string): number | null {
    // 匹配格式: "    ProxyEnable    REG_DWORD    0x1"
    const regex = new RegExp(`${valueName}\\s+REG_DWORD\\s+0x([0-9a-fA-F]+)`);
    const match = output.match(regex);
    if (!match) {
      return null;
    }
    return parseInt(match[1], 16);
  }

  /**
   * 从注册表输出中解析指定名称的字符串类型值
   * @param output reg query命令的原始输出
   * @param valueName 要查找的值名称
   * @returns 解析后的字符串值，解析失败返回null
   */
  private parseRegistryString(output: string, valueName: string): string | null {
    // 匹配格式: "    ProxyServer    REG_SZ    127.0.0.1:10809"
    const regex = new RegExp(`${valueName}\\s+REG_SZ\\s+(.+)`);
    const match = output.match(regex);
    if (!match) {
      return null;
    }
    return match[1].trim();
  }

  /**
   * 解析Windows代理字符串为Aria2兼容的代理URL
   * 支持多种代理格式：
   * - 简单格式: "127.0.0.1:10809" → "http://127.0.0.1:10809"
   * - 协议格式: "http=127.0.0.1:10809;https=127.0.0.1:10809"
   * - SOCKS格式: "socks=127.0.0.1:10808"
   * @param proxyStr Windows注册表中的代理字符串
   * @returns Aria2兼容的代理URL，解析失败返回null
   */
  private parseWindowsProxyString(proxyStr: string): string | null {
    if (!proxyStr || proxyStr.trim().length === 0) {
      return null;
    }

    const trimmed = proxyStr.trim();

    // 协议特定格式 (如 "http=127.0.0.1:10809;https=127.0.0.1:10809")
    if (trimmed.includes('=')) {
      return this.parseProtocolSpecificProxy(trimmed);
    }

    // 简单格式 "127.0.0.1:10809"，默认作为HTTP代理
    if (trimmed.includes(':')) {
      return `http://${trimmed}`;
    }

    return null;
  }

  /**
   * 解析协议特定的代理字符串
   * 从多个协议中选择最优代理，优先级: socks/socks5 > https > http
   * SOCKS5代理通常功能更完整，优先使用
   * @param proxyStr 包含多个协议的代理字符串
   * @returns 优先级最高的代理URL
   */
  private parseProtocolSpecificProxy(proxyStr: string): string | null {
    const parts = proxyStr.split(';');
    /** HTTP代理地址 */
    let httpProxy: string | null = null;
    /** HTTPS代理地址 */
    let httpsProxy: string | null = null;
    /** SOCKS代理地址 */
    let socksProxy: string | null = null;

    for (const part of parts) {
      const equalIndex = part.indexOf('=');
      if (equalIndex === -1) {
        continue;
      }

      const protocol = part.substring(0, equalIndex).trim().toLowerCase();
      const address = part.substring(equalIndex + 1).trim();

      if (!protocol || !address) {
        continue;
      }

      switch (protocol) {
        case 'socks':
        case 'socks5':
          socksProxy = `socks5://${address}`;
          break;
        case 'https':
          httpsProxy = `http://${address}`;
          break;
        case 'http':
          httpProxy = `http://${address}`;
          break;
      }
    }

    return socksProxy || httpsProxy || httpProxy;
  }

  /**
   * 检查代理是否与上次检测相比发生了变化
   * @param currentProxyUrl 当前检测到的代理URL
   * @returns 代理是否发生变化
   */
  hasProxyChanged(currentProxyUrl: string | null): boolean {
    return currentProxyUrl !== this.lastProxyUrl;
  }

  /**
   * 获取上次检测到的代理URL
   * @returns 上次检测到的代理URL，从未检测过则返回null
   */
  getLastProxyUrl(): string | null {
    return this.lastProxyUrl;
  }

  /**
   * 获取代理监控检查间隔时间
   * @returns 检查间隔毫秒数
   */
  getCheckInterval(): number {
    return PROXY_CHECK_INTERVAL;
  }
}
