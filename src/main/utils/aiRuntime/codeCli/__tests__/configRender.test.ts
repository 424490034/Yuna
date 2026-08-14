// info 配置渲染 helper 测试（JSONC 容错解析 + URL 归一化）

import {
  formatApiHost,
  hasApiVersion,
  openCodeNpmPackage,
  parseJson,
  piApiName,
  piBaseUrl,
  stripJsonC,
  withoutTrailingApiVersion,
  withoutTrailingSlash,
} from '../configRender';

describe('stripJsonC', () => {
  it('去除 // 行注释（含 url 中的 // 不受影响）', () => {
    const text = `{
      // 模型配置
      "baseUrl": "https://api.example.com/v1",
      "model": "claude-sonnet"
    }`;
    expect(JSON.parse(stripJsonC(text))).toEqual({
      baseUrl: 'https://api.example.com/v1',
      model: 'claude-sonnet',
    });
  });

  it('去除 /* */ 块注释', () => {
    const text = `{
      /* 官方注释 */
      "permissions": { "defaultMode": "default" }
    }`;
    expect(JSON.parse(stripJsonC(text))).toEqual({
      permissions: { defaultMode: 'default' },
    });
  });

  it('去除尾逗号（对象与数组）', () => {
    const text = `{
      "env": { "KEY": "v", },
      "roles": ["a", "b",],
    }`;
    expect(JSON.parse(stripJsonC(text))).toEqual({
      env: { KEY: 'v' },
      roles: ['a', 'b'],
    });
  });

  it('字符串内含 ,] 与转义引号不受影响', () => {
    const text = `["a,]", "b\\"c"]`;
    expect(JSON.parse(stripJsonC(text))).toEqual(['a,]', 'b"c']);
  });
});

describe('parseJson', () => {
  it('兼容 JSONC 注释与尾逗号解析', () => {
    const result = parseJson(`{
      // 注释
      "env": { "A": "1", },
    }`);
    expect(result.env).toEqual({ A: '1' });
  });

  it('纯 JSON 正常解析', () => {
    expect(parseJson('{"a": 1}')).toEqual({ a: 1 });
  });

  it('非法 JSON 回退空对象', () => {
    expect(parseJson('{ invalid json')).toEqual({});
  });

  it('空字符串回退空对象', () => {
    expect(parseJson('')).toEqual({});
  });
});

describe('URL 版本归一化', () => {
  it('withoutTrailingApiVersion 仅去末尾版本段', () => {
    expect(withoutTrailingApiVersion('https://api.example.com/v1')).toBe('https://api.example.com');
    expect(withoutTrailingApiVersion('https://api.example.com/v2beta/')).toBe('https://api.example.com');
    expect(withoutTrailingApiVersion('https://gateway.example.com/v1/xxx/v1beta')).toBe(
      'https://gateway.example.com/v1/xxx'
    );
    expect(withoutTrailingApiVersion('https://api.example.com/v1/chat')).toBe('https://api.example.com/v1/chat');
    expect(withoutTrailingApiVersion('https://api.example.com')).toBe('https://api.example.com');
  });

  it('withoutTrailingSlash 去尾斜杠', () => {
    expect(withoutTrailingSlash('https://api.example.com/')).toBe('https://api.example.com');
    expect(withoutTrailingSlash('https://api.example.com')).toBe('https://api.example.com');
  });

  it('hasApiVersion 识别路径中的版本段', () => {
    expect(hasApiVersion('https://api.example.com/v1')).toBe(true);
    expect(hasApiVersion('https://api.example.com/v2beta/')).toBe(true);
    expect(hasApiVersion('https://api.example.com/v1/chat')).toBe(true);
    expect(hasApiVersion('https://api.example.com')).toBe(false);
    expect(hasApiVersion('')).toBe(false);
  });

  it('formatApiHost 缺失版本段时补齐 /v1', () => {
    expect(formatApiHost('https://api.example.com')).toBe('https://api.example.com/v1');
    expect(formatApiHost('https://api.example.com/')).toBe('https://api.example.com/v1');
    expect(formatApiHost('https://api.example.com/v1')).toBe('https://api.example.com/v1');
    expect(formatApiHost('https://api.example.com/v1beta')).toBe('https://api.example.com/v1beta');
    expect(formatApiHost('')).toBe('');
  });

  it('formatApiHost 指定版本与关闭追加', () => {
    expect(formatApiHost('https://api.example.com', true, 'v1beta')).toBe('https://api.example.com/v1beta');
    expect(formatApiHost('https://api.example.com', false)).toBe('https://api.example.com');
  });

  it('piBaseUrl 按 api 类型归一化', () => {
    expect(piBaseUrl('google-generative-ai', 'https://api.example.com')).toBe('https://api.example.com/v1beta');
    expect(piBaseUrl('openai-completions', 'https://api.example.com')).toBe('https://api.example.com/v1');
    expect(piBaseUrl('openai-responses', 'https://api.example.com/v1')).toBe('https://api.example.com/v1');
    expect(piBaseUrl('anthropic-messages', 'https://api.example.com/')).toBe('https://api.example.com');
    expect(piBaseUrl('openai-completions', '')).toBe('');
  });

  it('openCodeNpmPackage 按供应商协议推导 npm 包', () => {
    expect(openCodeNpmPackage('anthropic-messages')).toBe('@ai-sdk/anthropic');
    expect(openCodeNpmPackage('openai-responses')).toBe('@ai-sdk/openai');
    expect(openCodeNpmPackage('google-gemini')).toBe('@ai-sdk/google');
    expect(openCodeNpmPackage('openai-completions')).toBe('@ai-sdk/openai-compatible');
    expect(openCodeNpmPackage(undefined)).toBe('@ai-sdk/openai-compatible');
  });

  it('piApiName 按供应商协议推导 Pi api 类型', () => {
    expect(piApiName('anthropic-messages')).toBe('anthropic-messages');
    expect(piApiName('google-gemini')).toBe('google-generative-ai');
    expect(piApiName('openai-responses')).toBe('openai-responses');
    expect(piApiName('openai-completions')).toBe('openai-completions');
    expect(piApiName(undefined)).toBe('openai-completions');
  });
});
