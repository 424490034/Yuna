/**
 * sherpa 兼容路径别名（Windows 非 ASCII 路径透传）
 *
 * sherpa-onnx 的 C++ 层用窄字符 API 校验/打开模型文件，含非 ASCII
 * 字符的路径（如中文用户名目录）会被 ANSI 代码页误读为不存在。
 * 对此类路径在恒为 ASCII 的公共目录（%PUBLIC%）下建目录 junction
 * 指向真实目录，经别名路径交给 sherpa；纯 ASCII 路径原样返回。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

/** 进程级 junction 缓存（真实目录 → 别名路径） */
const aliasCache = new Map<string, string>();

/** 判断路径是否全部为可打印 ASCII（纯 ASCII 直接放行） */
function isPureAscii(value: string): boolean {
  return /^[\x20-\x7e]*$/.test(value);
}

/**
 * 解析 sherpa 可读路径
 *
 * 非 ASCII 路径返回 %PUBLIC% 下 junction 别名；别名目录按真实目录
 * 哈希稳定命名，跨请求复用；创建失败时返回原路径（调用方按模型缺失
 * 走既有回落链路）。
 *
 * @param filePath 任意模型文件路径（取其所在目录做别名）
 * @returns sherpa 窄字符 API 可正确解析的路径
 */
export function resolveSherpaReadablePath(filePath: string): string {
  if (isPureAscii(filePath)) {
    return filePath;
  }
  const realDir = path.dirname(filePath);
  const cached = aliasCache.get(realDir);
  if (cached) {
    return path.join(cached, path.basename(filePath));
  }
  const anchor = process.env.PUBLIC;
  if (!anchor || !isPureAscii(anchor)) {
    return filePath;
  }
  const hash = createHash('sha1').update(realDir.toLowerCase()).digest('hex').slice(0, 12);
  const aliasDir = path.join(anchor, 'YunaSherpaAlias', hash);
  try {
    if (!fs.existsSync(aliasDir)) {
      fs.mkdirSync(path.dirname(aliasDir), { recursive: true });
      fs.symlinkSync(realDir, aliasDir, 'junction');
    }
    aliasCache.set(realDir, aliasDir);
    return path.join(aliasDir, path.basename(filePath));
  } catch {
    // info 别名创建失败（权限/并发）：退原路径，走模型缺失回落
    return filePath;
  }
}
