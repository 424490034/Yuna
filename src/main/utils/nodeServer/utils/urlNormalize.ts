// info URL 规范化工具(供主进程各模块共用)

// info 规范化页面 URL(去 hash / 去尾斜杠 / 统一小写 hostname)
export const normalizePageUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);
    urlObj.hash = '';

    // info hostname 统一小写
    urlObj.hostname = urlObj.hostname.toLowerCase();

    return urlObj.toString().replace(/\/$/, '');
  } catch {
    return url.trim().replace(/\/$/, '');
  }
};

// info 从 URL 提取域名(失败返回 'unknown',避免 nullable 字段写入失败)
export const extractDomain = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return 'unknown';
  }
};
