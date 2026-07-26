// info 浏览器 MCP 工具 - 纯逻辑辅助函数单元测试
// info 覆盖 normalizeUrlInput / truncateContent / convertContent / buildFetchExpression /
// info resolveTimeout / isSensitivePath 等纯函数

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  buildFetchExpression,
  convertContent,
  isSensitivePath,
  normalizeUrlInput,
  resolveTimeout,
  truncateContent,
} from '../utils';

// info 测试组:normalizeUrlInput
describe('browser: normalizeUrlInput URL 规范化', () => {
  // info 已含 http:// 前缀原样返回
  it('http:// 前缀的 URL 原样返回', () => {
    expect(normalizeUrlInput('http://example.com')).toBe('http://example.com');
  });

  // info 已含 https:// 前缀原样返回
  it('https:// 前缀的 URL 原样返回', () => {
    expect(normalizeUrlInput('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
  });

  // info 大写 HTTP 也识别
  it('HTTP:// 大写前缀的 URL 原样返回', () => {
    expect(normalizeUrlInput('HTTP://example.com')).toBe('HTTP://example.com');
  });

  // info 无协议的域名补 https://
  it('无协议的域名补全 https://', () => {
    expect(normalizeUrlInput('example.com')).toBe('https://example.com');
  });

  // info 多级域名也补全
  it('多级子域名补全 https://', () => {
    expect(normalizeUrlInput('sub.example.com')).toBe('https://sub.example.com');
  });

  // info 带端口的域名补全
  it('带端口的域名补全 https://', () => {
    expect(normalizeUrlInput('example.com:8080')).toBe('https://example.com:8080');
  });

  // info 纯搜索词转为 Google 搜索
  it('纯文本搜索词转为 Google 搜索 URL', () => {
    const result = normalizeUrlInput('hello world');
    expect(result).toBe('https://www.google.com/search?q=' + encodeURIComponent('hello world'));
  });

  // info 中文搜索词正确编码
  it('中文搜索词正确编码', () => {
    const result = normalizeUrlInput('人工智能');
    // info 应等于 Google 搜索 URL + 编码后的中文
    expect(result).toBe('https://www.google.com/search?q=' + encodeURIComponent('人工智能'));
    // info 应包含百分号编码结果(非原始中文)
    expect(result).not.toContain('人工智能');
    expect(result).toContain('%');
  });

  // info 空白被去除
  it('前后空白被去除', () => {
    expect(normalizeUrlInput('  https://example.com  ')).toBe('https://example.com');
  });
});

// info 测试组:truncateContent
describe('browser: truncateContent 内容截断', () => {
  // info 未超限原样返回
  it('字符串长度未超过上限时原样返回', () => {
    expect(truncateContent('hello', 100)).toBe('hello');
  });

  // info 恰好等于上限原样返回
  it('字符串长度恰好等于上限时原样返回', () => {
    expect(truncateContent('hello', 5)).toBe('hello');
  });

  // info 超过上限被截断
  it('字符串超过上限时被截断并附加标记', () => {
    const long = 'a'.repeat(150);
    const result = truncateContent(long, 100);
    expect(typeof result).toBe('string');
    expect((result as string).length).toBeLessThan(long.length);
    expect((result as string)).toContain('已截断');
    expect((result as string)).toContain('150');
  });

  // info 对象原样返回(不截断)
  it('对象原样返回,不截断', () => {
    const obj = { key: 'value' };
    expect(truncateContent(obj, 1)).toBe(obj);
  });

  // info 默认上限 100000
  it('未指定 maxChars 时默认上限 100000', () => {
    const content = 'a'.repeat(99);
    expect(truncateContent(content)).toBe(content);
  });
});

// info 测试组:convertContent
describe('browser: convertContent 内容格式转换', () => {
  // info html 格式原样返回
  it('html 格式原样返回', () => {
    const html = '<html><body>hi</body></html>';
    expect(convertContent(html, 'html')).toBe(html);
  });

  // info txt 格式原样返回(由 CDP 取 innerText)
  it('txt 格式原样返回', () => {
    const text = '纯文本内容';
    expect(convertContent(text, 'txt')).toBe(text);
  });

  // info markdown 格式调用 turndown
  it('markdown 格式将 HTML 转为 markdown', () => {
    const html = '<h1>标题</h1><p>段落</p>';
    const result = convertContent(html, 'markdown');
    expect(typeof result).toBe('string');
    expect(result).toContain('标题');
  });

  // info json 格式可解析时返回对象
  it('json 格式合法 JSON 返回对象', () => {
    const json = '{"key":"value"}';
    const result = convertContent(json, 'json');
    expect(result).toEqual({ key: 'value' });
  });

  // info json 格式不可解析时包装为 { data }
  it('json 格式非法 JSON 包装为 { data: raw }', () => {
    const invalid = '不是 JSON';
    const result = convertContent(invalid, 'json');
    expect(result).toEqual({ data: '不是 JSON' });
  });
});

// info 测试组:buildFetchExpression
describe('browser: buildFetchExpression CDP 表达式构造', () => {
  // info 无 selector 时 html 取 documentElement
  it('html 格式无 selector 取 documentElement.outerHTML', () => {
    const expr = buildFetchExpression('html');
    expect(expr).toBe('document.documentElement.outerHTML');
  });

  // info 无 selector 时 markdown 取 documentElement
  it('markdown 格式无 selector 取 documentElement.outerHTML', () => {
    const expr = buildFetchExpression('markdown');
    expect(expr).toBe('document.documentElement.outerHTML');
  });

  // info 无 selector 时 txt 取 body.innerText
  it('txt 格式无 selector 取 body.innerText', () => {
    const expr = buildFetchExpression('txt');
    expect(expr).toBe('document.body.innerText');
  });

  // info 无 selector 时 json 取 body.innerText
  it('json 格式无 selector 取 body.innerText', () => {
    const expr = buildFetchExpression('json');
    expect(expr).toBe('document.body.innerText');
  });

  // info 带 selector 时取该元素
  it('带 selector 时优先取该元素', () => {
    const expr = buildFetchExpression('html', '#main');
    expect(expr).toContain('document.querySelector("#main")');
    expect(expr).toContain('outerHTML');
  });

  // info selector 含特殊字符正确 JSON 编码
  it('selector 含双引号时正确转义', () => {
    const expr = buildFetchExpression('txt', 'div[data-test="foo"]');
    expect(expr).toContain('document.querySelector(');
    expect(expr).toContain('innerText');
  });
});

// info 测试组:resolveTimeout
describe('browser: resolveTimeout 超时解析', () => {
  // info 未定义返回默认值
  it('undefined 返回默认值', () => {
    expect(resolveTimeout(undefined, 5000)).toBe(5000);
  });

  // info null 返回默认值
  it('null 返回默认值', () => {
    expect(resolveTimeout(null as unknown as undefined, 5000)).toBe(5000);
  });

  // info 合法值原样返回
  it('合法正数原样返回', () => {
    expect(resolveTimeout(8000, 5000)).toBe(8000);
  });

  // info 零返回默认值
  it('0 返回默认值', () => {
    expect(resolveTimeout(0, 5000)).toBe(5000);
  });

  // info 负数返回默认值
  it('负数返回默认值', () => {
    expect(resolveTimeout(-100, 5000)).toBe(5000);
  });

  // info NaN 返回默认值
  it('NaN 返回默认值', () => {
    expect(resolveTimeout(NaN, 5000)).toBe(5000);
  });

  // info Infinity 返回默认值
  it('Infinity 返回默认值', () => {
    expect(resolveTimeout(Infinity, 5000)).toBe(5000);
  });

  // info 超过上限被钳制
  it('超过上限被钳制', () => {
    expect(resolveTimeout(120_000, 5000, 60_000)).toBe(60_000);
  });

  // info 等于上限不被钳制
  it('等于上限不被钳制', () => {
    expect(resolveTimeout(60_000, 5000, 60_000)).toBe(60_000);
  });
});

// info 测试组:isSensitivePath
describe('browser: isSensitivePath 敏感文件判定', () => {
  // info 普通 .env 系列被阻止
  it('.env / .env.local / .env.production 被判定为敏感', () => {
    expect(isSensitivePath('.env')).toBe(true);
    expect(isSensitivePath('.env.local')).toBe(true);
    expect(isSensitivePath('.env.production')).toBe(true);
    expect(isSensitivePath('.env.development.local')).toBe(true);
  });

  // info .env.example 不被阻止
  it('.env.example 模板文件允许', () => {
    expect(isSensitivePath('.env.example')).toBe(false);
  });

  // info 大小写不敏感
  it('.ENV 大写也识别', () => {
    expect(isSensitivePath('.ENV')).toBe(true);
    expect(isSensitivePath('.Env.Staging')).toBe(true);
  });

  // info 私钥/证书扩展
  it('pem/key/p12/pfx 扩展被阻止', () => {
    expect(isSensitivePath('server.key')).toBe(true);
    expect(isSensitivePath('cert.pem')).toBe(true);
    expect(isSensitivePath('bundle.p12')).toBe(true);
    expect(isSensitivePath('store.PFX')).toBe(true);
  });

  // info SSH 密钥精确匹配
  it('id_rsa 等 SSH 密钥被阻止', () => {
    expect(isSensitivePath('id_rsa')).toBe(true);
    expect(isSensitivePath('id_ed25519')).toBe(true);
    expect(isSensitivePath('id_ecdsa')).toBe(true);
  });

  // info credentials.json 被阻止
  it('credentials.json 被阻止', () => {
    expect(isSensitivePath('credentials.json')).toBe(true);
  });

  // info 普通文件允许
  it('普通源码文件允许', () => {
    expect(isSensitivePath('index.ts')).toBe(false);
    expect(isSensitivePath('README.md')).toBe(false);
    expect(isSensitivePath('package.json')).toBe(false);
    expect(isSensitivePath('env.ts')).toBe(false);
  });
});
