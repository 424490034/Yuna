/**
 * claudeCodeFingerprintCore 测试：版本/UA、beta 顺序、stainless 映射、官方端点判定
 *
 * @jest-environment node
 */

import {
  buildBetaHeader,
  buildClaudeCodeBetas,
  buildClaudeStainlessHeaders,
  CLAUDE_CODE_BETA,
  CLAUDE_CODE_SDK_VERSION,
  DEFAULT_CLAUDE_CODE_VERSION,
  getClaudeCodeUserAgent,
  isOfficialAnthropicBaseUrl,
  mapStainlessArch,
  mapStainlessOs,
  OAUTH_AUTH_BETA,
} from '../claudeCodeFingerprintCore';

describe('版本与 User-Agent', () => {
  it('缺省版本 2.1.336，UA 为 claude-cli 形态', () => {
    const saved = process.env.YUNA_CLAUDE_CODE_VERSION;
    delete process.env.YUNA_CLAUDE_CODE_VERSION;
    expect(DEFAULT_CLAUDE_CODE_VERSION).toBe('2.1.336');
    expect(getClaudeCodeUserAgent()).toBe('claude-cli/2.1.336 (external, cli)');
    if (saved !== undefined) {
      process.env.YUNA_CLAUDE_CODE_VERSION = saved;
    }
  });

  it('环境变量可覆盖版本', () => {
    const saved = process.env.YUNA_CLAUDE_CODE_VERSION;
    process.env.YUNA_CLAUDE_CODE_VERSION = '9.9.9';
    expect(getClaudeCodeUserAgent()).toBe('claude-cli/9.9.9 (external, cli)');
    if (saved === undefined) {
      delete process.env.YUNA_CLAUDE_CODE_VERSION;
    } else {
      process.env.YUNA_CLAUDE_CODE_VERSION = saved;
    }
  });
});

describe('beta 列表与顺序', () => {
  it('agent 请求以 claude-code 开头，oauth beta 紧随其后', () => {
    const betas = buildClaudeCodeBetas({ agentRequest: true, thinkingRequest: true });
    expect(betas[0]).toBe(CLAUDE_CODE_BETA);
    expect(betas[1]).toBe(OAUTH_AUTH_BETA);
    expect(betas).toContain('cache-diagnosis-2026-04-07');
    // info 尾部 fallback-credit 固定收尾
    expect(betas[betas.length - 1]).toBe('fallback-credit-2026-06-01');
  });

  it('侧查询不带 claude-code 与 effort，带 side-query/structured-outputs', () => {
    const betas = buildClaudeCodeBetas({ agentRequest: false, thinkingRequest: false });
    expect(betas).not.toContain(CLAUDE_CODE_BETA);
    expect(betas).toContain('claude-code-side-query-2026-09-29');
    expect(betas).toContain('structured-outputs-2025-12-15');
    expect(betas).not.toContain('effort-2025-11-24');
  });

  it('buildBetaHeader 保序去重', () => {
    expect(buildBetaHeader(['a', 'b'], ['b', 'c', ' a '])).toBe('a,b,c');
    expect(buildBetaHeader([], [])).toBe('');
  });
});

describe('stainless 映射与官方端点', () => {
  it('平台/架构映射为 wire 值', () => {
    expect(mapStainlessOs('win32')).toBe('Windows');
    expect(mapStainlessOs('darwin')).toBe('MacOS');
    expect(mapStainlessArch('x64')).toBe('x64');
    expect(mapStainlessArch('aarch64')).toBe('arm64');
  });

  it('stainless 头使用 SDK 版本 0.128.0', () => {
    const headers = buildClaudeStainlessHeaders({ platform: 'win32', arch: 'x64' });
    expect(headers['x-stainless-package-version']).toBe(CLAUDE_CODE_SDK_VERSION);
    expect(headers['x-stainless-runtime']).toBe('node');
  });

  it('官方端点识别要求精确 origin 或路径边界', () => {
    expect(isOfficialAnthropicBaseUrl(undefined)).toBe(true);
    expect(isOfficialAnthropicBaseUrl('https://api.anthropic.com/v1')).toBe(true);
    expect(isOfficialAnthropicBaseUrl('https://api.anthropic.com.evil.com')).toBe(false);
    expect(isOfficialAnthropicBaseUrl('https://proxy.example.com/anthropic')).toBe(false);
  });
});
