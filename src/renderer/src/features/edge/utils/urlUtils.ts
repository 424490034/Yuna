// info 检查字符串是否为有效的 URL
export const isValidURL = (str: string): boolean => {
  // info URL 正则匹配
  const res = str.match(
    /(http(s)?:\/\/.)?(www\.)?[-a-zA-Z0-9@:%._+~#=]{2,256}\.[a-z]{2,6}\b([-a-zA-Z0-9@:%_+.~#?&//=]*)/g,
  );

  return res !== null;
};

// info 检查字符串是否为本地地址
export const isLocalAddress = (str: string): boolean => {
  // info 移除协议前缀
  const cleanStr = str.replace(/^https?:\/\//, '');

  // info 检查 localhost 域名
  if (cleanStr.startsWith('localhost') || cleanStr.includes('localhost:')) {
    return true;
  }

  // info IP 地址正则匹配
  const ipMatch = cleanStr.match(
    /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?/,
  );

  if (ipMatch) {
    // info 提取 IP 各段
    const ip = ipMatch[1];
    const parts = ip.split('.').map(Number);

    // info 检查是否为有效 IP 地址
    if (parts.every((part) => part >= 0 && part <= 255)) {
      // info 127.0.0.0/8 回环地址
      if (parts[0] === 127) return true;

      // info 0.0.0.0 任意地址
      if (parts.every((part) => part === 0)) return true;

      // info 10.0.0.0/8 A 类私有地址
      if (parts[0] === 10) return true;

      // info 172.16.0.0/12 B 类私有地址
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;

      // info 192.168.0.0/16 C 类私有地址
      if (parts[0] === 192 && parts[1] === 168) return true;
    }
  }

  return false;
};

// info 搜索服务商搜索 URL 模板（对齐 VS Code browserSearch buildSearchUrl）
const SEARCH_URL_BUILDERS: Record<string, (query: string) => string> = {
  bing: (query) => `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
  google: (query) =>
    `https://www.google.com/search?q=${encodeURIComponent(query.replace(/%20/g, '+'))}`,
};

// info 处理 URL 输入(补全协议或转为搜索链接；provider 决定搜索跳转目标，默认 bing)
export const processUrl = (
  input: string,
  provider: 'bing' | 'google' = 'bing',
): string => {
  // info 去除首尾空白
  const trimmedInput = input.trim();

  // info 检查是否为本地地址（localhost/私有 IP 走 http，对齐 VS Code localhost 补 http:// 语义）
  if (isLocalAddress(trimmedInput)) {
    return trimmedInput.startsWith('http') ? trimmedInput : `http://${trimmedInput}`;
  }

  // info 检查是否为有效 URL
  if (isValidURL(trimmedInput)) {
    return trimmedInput.startsWith('http') ? trimmedInput : `https://${trimmedInput}`;
  }

  // info 否则作为搜索关键词跳转所选搜索引擎
  const builder = SEARCH_URL_BUILDERS[provider] ?? SEARCH_URL_BUILDERS.bing;
  return builder(trimmedInput);
};

// info 从 URL 中提取域名
export const extractDomain = (url: string): string => {
  try {
    // info 解析 URL 对象
    const urlObj = new URL(url);

    return urlObj.hostname;
  } catch {
    return '';
  }
};

// info 获取网站图标 URL
export const getFaviconUrl = (url: string): string => {
  try {
    // info 解析 URL 对象
    const urlObj = new URL(url);

    return `${urlObj.origin}/favicon.ico`;
  } catch {
    return '';
  }
};

// info 规范化页面 URL(去 hash / 去尾斜杠 / 统一小写 hostname)
export const normalizePageUrl = (url: string): string => {
  try {
    // info 解析 URL 对象
    const urlObj = new URL(url);
    // info 移除 hash
    urlObj.hash = '';
    // info hostname 统一小写
    urlObj.hostname = urlObj.hostname.toLowerCase();

    return urlObj.toString().replace(/\/$/, '');
  } catch {
    // info 解析失败时做简单清理
    return url.trim().replace(/\/$/, '');
  }
};
