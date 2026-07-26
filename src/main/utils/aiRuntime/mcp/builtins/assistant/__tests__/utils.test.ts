// info Assistant MCP Server - 纯逻辑辅助函数单元测试
// info 覆盖 isAllowedNavigationPath / normalizeNavigationPath / serializeQuery /
// info isBlockedSourceFile / resolveLogLines / tailLines / extractErrorLines /
// info redactUrlToOrigin / isPathWithinRoot / truncateFileContent 等纯函数

import {
  extractErrorLines,
  formatBytes,
  formatMemoryBytes,
  isBlockedSourceFile,
  isFileSizeExceeded,
  isPathWithinRoot,
  normalizeNavigationPath,
  redactUrlToOrigin,
  resolveLogLines,
  serializeQuery,
  tailLines,
  truncateFileContent,
} from '../utils';
import { isAllowedNavigationPath } from '../utils';

// info 测试组:isAllowedNavigationPath
describe('assistant: isAllowedNavigationPath 路径白名单', () => {
  // info 精确匹配允许
  it('/ai/chat 精确匹配允许', () => {
    expect(isAllowedNavigationPath('/ai/chat')).toBe(true);
  });

  // info 嵌套路径允许
  it('/ai/chat/assistant-1 嵌套路径允许', () => {
    expect(isAllowedNavigationPath('/ai/chat/assistant-1')).toBe(true);
  });

  // info 白名单根路径允许
  it('/settings 允许', () => {
    expect(isAllowedNavigationPath('/settings')).toBe(true);
  });

  // info /settings 子路径允许
  it('/settings/ai 子路径允许', () => {
    expect(isAllowedNavigationPath('/settings/ai')).toBe(true);
  });

  // info 根路径拒绝
  it('/ 根路径拒绝', () => {
    expect(isAllowedNavigationPath('/')).toBe(false);
  });

  // info 未列入白名单的路径拒绝
  it('/admin 拒绝(不在白名单)', () => {
    expect(isAllowedNavigationPath('/admin')).toBe(false);
  });

  // info 看似前缀但不是完整路径的拒绝
  it('/ai-evolution 拒绝(伪前缀)', () => {
    expect(isAllowedNavigationPath('/ai-evolution')).toBe(false);
  });

  // info 相对路径拒绝
  it('ai/chat 相对路径拒绝', () => {
    expect(isAllowedNavigationPath('ai/chat')).toBe(false);
  });

  // info 空串拒绝
  it('空串拒绝', () => {
    expect(isAllowedNavigationPath('')).toBe(false);
  });
});

// info 测试组:normalizeNavigationPath
describe('assistant: normalizeNavigationPath 路径规范化', () => {
  // info 已含 / 前缀原样返回
  it('已含 / 前缀原样返回', () => {
    expect(normalizeNavigationPath('/settings')).toBe('/settings');
  });

  // info 无 / 前缀补全
  it('无 / 前缀补全', () => {
    expect(normalizeNavigationPath('settings')).toBe('/settings');
  });

  // info 多段路径补全
  it('多段路径补全', () => {
    expect(normalizeNavigationPath('ai/chat')).toBe('/ai/chat');
  });
});

// info 测试组:serializeQuery
describe('assistant: serializeQuery 查询参数序列化', () => {
  // info 简单对象
  it('简单对象序列化为 ?k=v', () => {
    expect(serializeQuery({ id: 'abc' })).toBe('?id=abc');
  });

  // info 多字段对象
  it('多字段对象序列化', () => {
    const qs = serializeQuery({ a: '1', b: '2' });
    expect(qs.startsWith('?')).toBe(true);
    expect(qs).toContain('a=1');
    expect(qs).toContain('b=2');
  });

  // info undefined 返回空串
  it('undefined 返回空串', () => {
    expect(serializeQuery(undefined)).toBe('');
  });

  // info null 返回空串
  it('null 返回空串', () => {
    expect(serializeQuery(null as unknown as undefined)).toBe('');
  });

  // info 空对象返回空串
  it('空对象返回空串', () => {
    expect(serializeQuery({})).toBe('');
  });

  // info 非字符串值被忽略
  it('非字符串值被忽略', () => {
    expect(serializeQuery({ num: 123, bool: true, str: 'ok' })).toBe('?str=ok');
  });
});

// info 测试组:isBlockedSourceFile
describe('assistant: isBlockedSourceFile 敏感文件判定', () => {
  // info .env 系列被阻止
  it('.env / .env.local / .env.production 被阻止', () => {
    expect(isBlockedSourceFile('.env')).toBe(true);
    expect(isBlockedSourceFile('.env.local')).toBe(true);
    expect(isBlockedSourceFile('.env.production')).toBe(true);
  });

  // info .env.example 允许
  it('.env.example 模板文件允许', () => {
    expect(isBlockedSourceFile('.env.example')).toBe(false);
  });

  // info 大小写不敏感
  it('.ENV 大写也识别', () => {
    expect(isBlockedSourceFile('.ENV')).toBe(true);
  });

  // info 私钥扩展
  it('pem/key/p12/pfx 扩展被阻止', () => {
    expect(isBlockedSourceFile('server.key')).toBe(true);
    expect(isBlockedSourceFile('cert.pem')).toBe(true);
    expect(isBlockedSourceFile('bundle.p12')).toBe(true);
    expect(isBlockedSourceFile('store.PFX')).toBe(true);
  });

  // info SSH 密钥
  it('id_rsa 等 SSH 密钥被阻止', () => {
    expect(isBlockedSourceFile('id_rsa')).toBe(true);
    expect(isBlockedSourceFile('id_ed25519')).toBe(true);
  });

  // info credentials.json
  it('credentials.json 被阻止', () => {
    expect(isBlockedSourceFile('credentials.json')).toBe(true);
  });

  // info 普通文件允许
  it('普通源码文件允许', () => {
    expect(isBlockedSourceFile('index.ts')).toBe(false);
    expect(isBlockedSourceFile('README.md')).toBe(false);
  });
});

// info 测试组:resolveLogLines
describe('assistant: resolveLogLines 行数解析', () => {
  // info 未定义返回 50
  it('undefined 返回默认 50', () => {
    expect(resolveLogLines(undefined)).toBe(50);
  });

  // info null 返回 50
  it('null 返回默认 50', () => {
    expect(resolveLogLines(null as unknown as undefined)).toBe(50);
  });

  // info 合法值原样返回
  it('100 原样返回', () => {
    expect(resolveLogLines(100)).toBe(100);
  });

  // info 0 返回 50
  it('0 返回默认 50', () => {
    expect(resolveLogLines(0)).toBe(50);
  });

  // info 负数返回 50
  it('负数返回默认 50', () => {
    expect(resolveLogLines(-10)).toBe(50);
  });

  // info NaN 返回 50
  it('NaN 返回默认 50', () => {
    expect(resolveLogLines(NaN)).toBe(50);
  });

  // info 超过上限被钳制
  it('1000 被钳制为 500', () => {
    expect(resolveLogLines(1000)).toBe(500);
  });

  // info 浮点数向下取整
  it('50.9 向下取整为 50', () => {
    expect(resolveLogLines(50.9)).toBe(50);
  });

  // info 1 是允许的最小值
  it('1 原样返回', () => {
    expect(resolveLogLines(1)).toBe(1);
  });
});

// info 测试组:tailLines
describe('assistant: tailLines 取末尾行', () => {
  // info 未超行数原样返回
  it('内容行数少于 N 时原样返回(连接形式)', () => {
    expect(tailLines('a\nb\nc', 5)).toBe('a\nb\nc');
  });

  // info 超过行数取最后 N 行
  it('内容行数超过 N 时取最后 N 行', () => {
    expect(tailLines('a\nb\nc\nd\ne', 3)).toBe('c\nd\ne');
  });

  // info N=1 取最后一行
  it('N=1 取最后一行', () => {
    expect(tailLines('a\nb\nc', 1)).toBe('c');
  });

  // info 空串返回空串
  it('空串返回空串', () => {
    expect(tailLines('', 3)).toBe('');
  });

  // info 单行内容
  it('单行内容原样返回', () => {
    expect(tailLines('only', 10)).toBe('only');
  });
});

// info 测试组:extractErrorLines
describe('assistant: extractErrorLines 错误行提取', () => {
  // info 提取 ERROR 行
  it('提取包含 ERROR 的行', () => {
    const content = '[INFO] start\n[ERROR] failed\n[INFO] end';
    const result = extractErrorLines(content, 10);
    expect(result).toEqual(['[ERROR] failed']);
  });

  // info 提取 WARN 行
  it('提取包含 WARN 的行', () => {
    const content = '[INFO] start\n[WARN] deprecated\n[INFO] end';
    const result = extractErrorLines(content, 10);
    expect(result).toEqual(['[WARN] deprecated']);
  });

  // info 小写 error/warn 也识别
  it('小写 error/warn 也识别', () => {
    const content = '[error] something\n[warn] another';
    const result = extractErrorLines(content, 10);
    expect(result).toEqual(['[error] something', '[warn] another']);
  });

  // info 无匹配返回空数组
  it('无匹配返回空数组', () => {
    const content = '[INFO] start\n[DEBUG] debug\n[INFO] end';
    expect(extractErrorLines(content, 10)).toEqual([]);
  });

  // info limit 限制返回数量
  it('limit 限制返回数量', () => {
    const content = '[ERROR] 1\n[ERROR] 2\n[ERROR] 3\n[ERROR] 4';
    const result = extractErrorLines(content, 2);
    expect(result).toHaveLength(2);
  });

  // info 结果按时间顺序返回(倒序扫描后 reverse)
  it('结果按时间顺序返回', () => {
    const content = '[ERROR] 1\n[ERROR] 2\n[ERROR] 3';
    const result = extractErrorLines(content, 10);
    expect(result).toEqual(['[ERROR] 1', '[ERROR] 2', '[ERROR] 3']);
  });
});

// info 测试组:redactUrlToOrigin
describe('assistant: redactUrlToOrigin URL 脱敏', () => {
  // info 完整 URL 仅保留 origin
  it('含用户名密码的 URL 仅保留 origin', () => {
    expect(redactUrlToOrigin('https://user:pass@example.com/path?token=secret')).toBe(
      'https://example.com',
    );
  });

  // info 带端口的 URL 保留端口
  it('带端口的 URL 保留端口', () => {
    expect(redactUrlToOrigin('http://localhost:8080/api?q=1')).toBe('http://localhost:8080');
  });

  // info undefined 返回 undefined
  it('undefined 返回 undefined', () => {
    expect(redactUrlToOrigin(undefined)).toBeUndefined();
  });

  // info 空串返回空串
  it('空串返回空串', () => {
    expect(redactUrlToOrigin('')).toBe('');
  });

  // info null 返回 undefined
  it('null 返回 undefined', () => {
    expect(redactUrlToOrigin(null)).toBeUndefined();
  });

  // info 无法解析的 URL 返回原始字符串
  it('无效 URL 返回原始字符串', () => {
    expect(redactUrlToOrigin('not-a-url')).toBe('not-a-url');
  });
});

// info 测试组:isPathWithinRoot
describe('assistant: isPathWithinRoot 路径包含校验', () => {
  // info 子路径允许
  it('/root/sub/file 在 /root 内', () => {
    expect(isPathWithinRoot('/root/sub/file', '/root')).toBe(true);
  });

  // info 完全相等允许
  it('/root 等于 /root', () => {
    expect(isPathWithinRoot('/root', '/root')).toBe(true);
  });

  // info 兄弟路径拒绝(避免前缀绕过)
  it('/root-evil/file 不在 /root 内(避免前缀绕过)', () => {
    expect(isPathWithinRoot('/root-evil/file', '/root')).toBe(false);
  });

  // info 完全不同的路径拒绝
  it('/etc/passwd 不在 /app 内', () => {
    expect(isPathWithinRoot('/etc/passwd', '/app')).toBe(false);
  });

  // info 相对路径规范化
  it('含 .. 的路径被规范化', () => {
    expect(isPathWithinRoot('/root/sub/../file', '/root')).toBe(true);
  });

  // info 越界 .. 拒绝
  it('含越界 .. 的路径被拒绝', () => {
    expect(isPathWithinRoot('/root/../etc/passwd', '/root')).toBe(false);
  });
});

// info 测试组:truncateFileContent
describe('assistant: truncateFileContent 文件内容截断', () => {
  // info 未超行数原样返回
  it('行数未超过上限原样返回', () => {
    expect(truncateFileContent('line1\nline2', 100)).toBe('line1\nline2');
  });

  // info 超过上限被截断
  it('行数超过上限被截断并附加标记', () => {
    const content = Array.from({ length: 50 }, (_, i) => `line${i}`).join('\n');
    const result = truncateFileContent(content, 10);
    expect(result).toContain('已截断');
    expect(result).toContain('50');
  });

  // info 默认上限 1000 行
  it('默认上限 1000 行', () => {
    const content = Array.from({ length: 999 }, (_, i) => `line${i}`).join('\n');
    expect(truncateFileContent(content)).toBe(content);
  });
});

// info 测试组:formatBytes
describe('assistant: formatBytes 字节数格式化', () => {
  // info 小于 1KB 显示 B
  it('512 字节显示为 512B', () => {
    expect(formatBytes(512)).toBe('512B');
  });

  // info KB 级
  it('2048 字节显示为 2KB', () => {
    expect(formatBytes(2048)).toBe('2KB');
  });

  // info MB 级
  it('1MB 显示为 1MB', () => {
    expect(formatBytes(1024 * 1024)).toBe('1MB');
  });

  // info 0 字节
  it('0 字节显示为 0B', () => {
    expect(formatBytes(0)).toBe('0B');
  });
});

// info 测试组:formatMemoryBytes
describe('assistant: formatMemoryBytes 内存字节数格式化', () => {
  // info 1GB
  it('1GB 字节显示为 1GB', () => {
    expect(formatMemoryBytes(1024 * 1024 * 1024)).toBe('1GB');
  });

  // info 8GB
  it('8GB 字节显示为 8GB', () => {
    expect(formatMemoryBytes(8 * 1024 * 1024 * 1024)).toBe('8GB');
  });

  // info 小于 1GB 显示 0GB
  it('小于 1GB 显示为 0GB', () => {
    expect(formatMemoryBytes(500 * 1024 * 1024)).toBe('0GB');
  });
});

// info 测试组:isFileSizeExceeded
describe('assistant: isFileSizeExceeded 文件大小校验', () => {
  // info 未超限返回 false
  it('100 字节未超过 200KB 上限', () => {
    expect(isFileSizeExceeded(100)).toBe(false);
  });

  // info 超限返回 true
  it('300KB 超过 200KB 上限', () => {
    expect(isFileSizeExceeded(300 * 1024)).toBe(true);
  });

  // info 自定义上限
  it('500 字节超过自定义上限 400', () => {
    expect(isFileSizeExceeded(500, 400)).toBe(true);
  });
});
