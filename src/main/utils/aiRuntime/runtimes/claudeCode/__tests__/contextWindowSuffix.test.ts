/**
 * @jest-environment node
 */
// info 上下文窗口后缀处理模块单元测试
// info 验证 [1m] 后缀追加逻辑与官方端点识别

// info Mock 外部依赖（logger 在主进程中依赖 electron，需隔离）
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 引入被测模块
import {
  isAnthropicOfficialHost,
  with1mSuffix,
  ANTHROPIC_OFFICIAL_HOST,
  CONTEXT_WINDOW_1M,
} from '../contextWindowSuffix';

// info 测试组：isAnthropicOfficialHost 官方端点识别
describe('contextWindowSuffix - isAnthropicOfficialHost 官方端点识别', () => {
  // info 测试用例：官方 HTTPS 端点识别为官方
  it('https://api.anthropic.com 识别为官方端点', () => {
    // info 断言返回 true
    expect(isAnthropicOfficialHost('https://api.anthropic.com')).toBe(true);
  });

  // info 测试用例：localhost 识别为非官方
  it('http://localhost:8080 识别为非官方端点', () => {
    // info 断言返回 false
    expect(isAnthropicOfficialHost('http://localhost:8080')).toBe(false);
  });

  // info 测试用例：未提供 baseUrl 视为官方默认端点
  it('未提供 baseUrl 视为官方端点', () => {
    // info 断言返回 true
    expect(isAnthropicOfficialHost(undefined)).toBe(true);
  });

  // info 测试用例：空字符串视为官方默认端点
  it('空字符串 baseUrl 视为官方端点', () => {
    // info 断言返回 true
    expect(isAnthropicOfficialHost('')).toBe(true);
  });

  // info 测试用例：无效 URL 保守判定为非官方
  it('无效 URL 保守判定为非官方端点', () => {
    // info 断言返回 false
    expect(isAnthropicOfficialHost('not-a-valid-url')).toBe(false);
  });

  // info 测试用例：包含路径但 host 正确的端点识别为官方
  it('https://api.anthropic.com/v1/messages 识别为官方端点（hostname 精确匹配）', () => {
    // info 断言返回 true（hostname 仍为 api.anthropic.com）
    expect(isAnthropicOfficialHost('https://api.anthropic.com/v1/messages')).toBe(true);
  });

  // info 测试用例：尾部斜杠的端点识别为官方
  it('https://api.anthropic.com/ 识别为官方端点', () => {
    // info 断言返回 true
    expect(isAnthropicOfficialHost('https://api.anthropic.com/')).toBe(true);
  });

  // info 安全测试用例：evil.com/api.anthropic.com 不可绕过（核心修复点）
  it('evil.com/api.anthropic.com 不可绕过 host 检测', () => {
    // info 此前 String.includes() 实现会被此类 URL 绕过
    expect(isAnthropicOfficialHost('https://evil.com/api.anthropic.com')).toBe(false);
  });

  // info 安全测试用例：api.anthropic.com.evil.com 不可绕过
  it('api.anthropic.com.evil.com 不可绕过 host 检测', () => {
    // info 子域伪装也不可绕过
    expect(isAnthropicOfficialHost('https://api.anthropic.com.evil.com')).toBe(false);
  });

  // info 安全测试用例：主机名包含但非精确匹配的代理被识别为非官方
  it('https://anthropic.mycorp.com 识别为非官方端点', () => {
    // info 企业代理不可绕过
    expect(isAnthropicOfficialHost('https://anthropic.mycorp.com')).toBe(false);
  });

  // info 安全测试用例：路径中带 anthropic 的第三方端点被识别为非官方
  it('https://api.deepseek.com/anthropic 识别为非官方端点', () => {
    // info 第三方代理路径伪装不可绕过
    expect(isAnthropicOfficialHost('https://api.deepseek.com/anthropic')).toBe(false);
  });

  // info 测试用例：自定义端口但 host 正确识别为官方
  it('https://api.anthropic.com:443 识别为官方端点（端口不影响 hostname）', () => {
    // info URL.hostname 不包含端口
    expect(isAnthropicOfficialHost('https://api.anthropic.com:443')).toBe(true);
  });
});

// info 测试组：with1mSuffix 后缀追加逻辑
describe('contextWindowSuffix - with1mSuffix 后缀追加逻辑', () => {
  // info 测试用例：第三方端点 + 1M 窗口 → 追加后缀
  it('第三方端点且上下文窗口达 1M 时追加 [1m] 后缀', () => {
    // info 执行后缀追加
    const result = with1mSuffix('claude-sonnet-4', 'http://localhost:8080', 1000000);
    // info 断言结果带 [1m] 后缀
    expect(result).toBe('claude-sonnet-4[1m]');
  });

  // info 测试用例：官方端点不追加后缀
  it('官方端点不追加 [1m] 后缀', () => {
    // info 执行后缀追加
    const result = with1mSuffix('claude-sonnet-4', 'https://api.anthropic.com', 1000000);
    // info 断言结果不带后缀
    expect(result).toBe('claude-sonnet-4');
  });

  // info 测试用例：上下文窗口不足不追加后缀
  it('上下文窗口不足 1M 时不追加后缀', () => {
    // info 执行后缀追加
    const result = with1mSuffix('claude-sonnet-4', 'http://localhost:8080', 200000);
    // info 断言结果不带后缀
    expect(result).toBe('claude-sonnet-4');
  });

  // info 测试用例：已有后缀不重复追加
  it('模型名已携带 [1m] 后缀时不重复追加', () => {
    // info 执行后缀追加
    const result = with1mSuffix('claude-sonnet-4[1m]', 'http://localhost:8080', 1000000);
    // info 断言结果保持原样
    expect(result).toBe('claude-sonnet-4[1m]');
  });

  // info 测试用例：空模型名原样返回
  it('空模型名原样返回 undefined', () => {
    // info 执行后缀追加
    const result = with1mSuffix(undefined, 'http://localhost:8080', 1000000);
    // info 断言返回 undefined
    expect(result).toBeUndefined();
  });

  // info 测试用例：未声明上下文窗口不追加后缀
  it('未声明上下文窗口时不追加后缀', () => {
    // info 执行后缀追加
    const result = with1mSuffix('claude-sonnet-4', 'http://localhost:8080', undefined);
    // info 断言结果不带后缀
    expect(result).toBe('claude-sonnet-4');
  });
});

// info 测试组：常量导出
describe('contextWindowSuffix - 常量导出', () => {
  // info 测试用例：官方主机名常量
  it('ANTHROPIC_OFFICIAL_HOST 常量为 api.anthropic.com', () => {
    // info 断言常量值
    expect(ANTHROPIC_OFFICIAL_HOST).toBe('api.anthropic.com');
  });

  // info 测试用例：1M 上下文窗口阈值常量
  it('CONTEXT_WINDOW_1M 常量为 1000000', () => {
    // info 断言常量值
    expect(CONTEXT_WINDOW_1M).toBe(1_000_000);
  });
});
