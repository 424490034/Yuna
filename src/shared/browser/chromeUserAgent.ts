// 共享：Chrome 风格 User-Agent 与 UA 客户端提示（Sec-CH-UA）权威生成器
// 定位：主进程与渲染层共用的唯一指纹来源，输出与 Electron 内置 Chromium 版本一致的纯 Chrome 指纹
// 说明：UA 不携带 Electron/产品名后缀；品牌列表按 Chromium GREASE 算法生成，保证 UA 与客户端提示自洽

/** UA 客户端提示品牌项（brand 如 "Chromium"；version 为主版本或全版本） */
export interface UserAgentBrandVersion {
  brand: string;
  version: string;
}

// 兜底 Chrome 版本（仅在无法探测 process.versions.chrome 与 UA 的环境使用）
const FALLBACK_CHROME_VERSION = '142.0.0.0';

// Chromium GREASE 混淆字符表（components/embedder_support/user_agent_utils.cc GetGreasedUserAgentBrandVersion）
const GREASEY_CHARS = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_'];

// Chromium GREASE 版本表
const GREASED_VERSIONS = ['8', '99', '24'];

// 3 元素稳定置换表（Chromium GetRandomOrder：orders[seed % 6]，shuffled[order[i]] = list[i]）
const BRAND_PERMUTATIONS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

// 渲染层 navigator.userAgentData 的最小类型描述
interface NavigatorUADataLike {
  readonly platform?: string;
}

// 解析当前运行平台（win32/darwin/linux；主进程走 process.platform，渲染层回落 navigator）
function runtimePlatform(): 'win32' | 'darwin' | 'linux' {
  if (typeof process !== 'undefined' && process.platform) {
    if (process.platform === 'darwin') {
      return 'darwin';
    }
    if (process.platform === 'linux') {
      return 'linux';
    }
  }
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { userAgentData?: NavigatorUADataLike })
      : undefined;
  const dataPlatform = nav?.userAgentData?.platform ?? nav?.platform;
  if (dataPlatform === 'macOS') {
    return 'darwin';
  }
  if (dataPlatform === 'Linux') {
    return 'linux';
  }
  return 'win32';
}

// 解析内置 Chromium 全版本号（process.versions.chrome → 当前 UA → 兜底常量）
function runtimeChromeFullVersion(): string {
  if (typeof process !== 'undefined' && process.versions?.chrome) {
    return process.versions.chrome;
  }
  if (typeof navigator !== 'undefined') {
    const match = navigator.userAgent.match(/Chrome\/([\d.]+)/);
    if (match && match[1]) {
      return match[1];
    }
  }
  return FALLBACK_CHROME_VERSION;
}

// 生成纯 Chrome 风格 UA（跟随内置 Chromium 版本；不含 Electron/自定义产品后缀）
export function resolveChromeLikeUserAgent(): string {
  const chromeVersion = runtimeChromeFullVersion();
  const platform = runtimePlatform();
  if (platform === 'darwin') {
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
  }
  if (platform === 'linux') {
    return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
  }
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

// 按 Chromium GREASE 算法生成品牌列表（GREASE + Chromium + Google Chrome，顺序随主版本置换）
// @param versionType major 输出主版本（Sec-CH-UA），full 输出全版本（Full-Version-List）
function buildBrandVersionList(versionType: 'major' | 'full'): UserAgentBrandVersion[] {
  const fullVersion = runtimeChromeFullVersion();
  const majorVersion = fullVersion.split('.')[0] ?? FALLBACK_CHROME_VERSION.split('.')[0];
  const seed = Number.parseInt(majorVersion, 10) || 0;

  // GREASE 品牌：Not + chars[seed%11] + A + chars[(seed+1)%11] + Brand；版本取自版本表
  const greaseBrand = `Not${GREASEY_CHARS[seed % GREASEY_CHARS.length]}A${GREASEY_CHARS[(seed + 1) % GREASEY_CHARS.length]}Brand`;
  const greaseVersion = GREASED_VERSIONS[seed % GREASED_VERSIONS.length];
  const greaseFullVersion = greaseVersion.includes('.') ? greaseVersion : `${greaseVersion}.0.0.0`;

  const brandVersionList: UserAgentBrandVersion[] = [
    {
      brand: greaseBrand,
      version: versionType === 'full' ? greaseFullVersion : greaseVersion,
    },
    {
      brand: 'Chromium',
      version: versionType === 'full' ? fullVersion : majorVersion,
    },
    {
      brand: 'Google Chrome',
      version: versionType === 'full' ? fullVersion : majorVersion,
    },
  ];

  // 稳定置换（与 Chromium ShuffleBrandList 一致：shuffled[order[i]] = list[i]）
  const order = BRAND_PERMUTATIONS[seed % BRAND_PERMUTATIONS.length];
  const shuffled: UserAgentBrandVersion[] = [];
  for (let i = 0; i < brandVersionList.length; i++) {
    shuffled[order[i]] = brandVersionList[i];
  }
  return shuffled;
}

// 生成 Sec-CH-UA 品牌列表（主版本；顺序与同主版本真实 Chrome 一致）
export function resolveUserAgentBrands(): UserAgentBrandVersion[] {
  return buildBrandVersionList('major');
}

// 生成 Sec-CH-UA-Full-Version-List 品牌列表（全版本）
export function resolveUserAgentFullVersionBrands(): UserAgentBrandVersion[] {
  return buildBrandVersionList('full');
}

// 将品牌列表序列化为 Sec-CH-UA 请求头值（"brand";v="version" 逗号连接）
export function serializeSecChUa(brands: UserAgentBrandVersion[]): string {
  return brands.map((item) => `"${item.brand}";v="${item.version}"`).join(', ');
}

// 解析 Sec-CH-UA-Platform 值（Windows/macOS/Linux，与 UA 平台段一致）
export function resolveSecChUaPlatform(): string {
  const platform = runtimePlatform();
  if (platform === 'darwin') {
    return 'macOS';
  }
  if (platform === 'linux') {
    return 'Linux';
  }
  return 'Windows';
}
