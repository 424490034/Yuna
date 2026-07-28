// info 端点解析工具单元测试

import { EndpointType } from '../extensions/types';
import {
  getDefaultEndpoint,
  buildApiUrl,
  extractBaseDomain,
  isStreamCompatible,
  getChatCompletionPath,
} from '../endpoint';

describe('getDefaultEndpoint', () => {
  // info OpenAI Chat Completions 应返回正确的默认配置
  it('should return correct default for openai chat completions', () => {
    const config = getDefaultEndpoint(EndpointType.OPENAI_CHAT_COMPLETIONS);
    expect(config.baseUrl).toBe('https://api.openai.com/v1');
    expect(config.adapterFamily).toBe('openai');
  });

  // info Anthropic Messages 应返回正确的默认配置
  it('should return correct default for anthropic messages', () => {
    const config = getDefaultEndpoint(EndpointType.ANTHROPIC_MESSAGES);
    expect(config.baseUrl).toBe('https://api.anthropic.com');
    expect(config.adapterFamily).toBe('anthropic');
  });

  // info Gemini 应返回正确的默认配置
  it('should return correct default for gemini', () => {
    const config = getDefaultEndpoint(EndpointType.GOOGLE_GEMINI);
    expect(config.baseUrl).toBe('https://generativelanguage.googleapis.com');
    expect(config.adapterFamily).toBe('gemini');
  });

  // info Ollama 应返回正确的默认配置
  it('should return correct default for ollama', () => {
    const config = getDefaultEndpoint(EndpointType.OLLAMA_CHAT);
    expect(config.baseUrl).toBe('http://localhost:11434');
    expect(config.adapterFamily).toBe('openai');
  });

  // info 未知端点类型应返回空 baseUrl 和 openai adapterFamily
  it('should return fallback for unknown endpoint type', () => {
    const config = getDefaultEndpoint('unknown-type' as EndpointType);
    expect(config.baseUrl).toBe('');
    expect(config.adapterFamily).toBe('openai');
  });
});

describe('buildApiUrl', () => {
  // info 应正确拼接 baseUrl 和 path
  it('should concatenate baseUrl and path', () => {
    expect(buildApiUrl('https://api.openai.com/v1', 'chat/completions'))
      .toBe('https://api.openai.com/v1/chat/completions');
  });

  // info 应处理 baseUrl 尾部斜杠
  it('should handle trailing slash in baseUrl', () => {
    expect(buildApiUrl('https://api.openai.com/v1/', 'chat/completions'))
      .toBe('https://api.openai.com/v1/chat/completions');
  });

  // info 应处理 path 头部斜杠
  it('should handle leading slash in path', () => {
    expect(buildApiUrl('https://api.openai.com/v1', '/chat/completions'))
      .toBe('https://api.openai.com/v1/chat/completions');
  });

  // info 应处理两端都有斜杠的情况
  it('should handle slashes on both ends', () => {
    expect(buildApiUrl('https://api.openai.com/v1/', '/chat/completions'))
      .toBe('https://api.openai.com/v1/chat/completions');
  });

  // info 空 baseUrl 应返回 path
  it('should handle empty baseUrl', () => {
    expect(buildApiUrl('', 'chat/completions')).toBe('/chat/completions');
  });
});

describe('extractBaseDomain', () => {
  // info 应从完整 URL 中提取域名
  it('should extract domain from full URL', () => {
    expect(extractBaseDomain('https://api.openai.com/v1')).toBe('https://api.openai.com');
  });

  // info 应保留端口号
  it('should preserve port number', () => {
    expect(extractBaseDomain('http://localhost:11434/api')).toBe('http://localhost:11434');
  });

  // info 无效 URL 应返回原值
  it('should return original for invalid URL', () => {
    expect(extractBaseDomain('not-a-url')).toBe('not-a-url');
  });
});

describe('isStreamCompatible', () => {
  // info 主流端点类型应兼容流式
  it('should return true for mainstream endpoints', () => {
    expect(isStreamCompatible(EndpointType.OPENAI_CHAT_COMPLETIONS)).toBe(true);
    expect(isStreamCompatible(EndpointType.OPENAI_RESPONSES)).toBe(true);
    expect(isStreamCompatible(EndpointType.ANTHROPIC_MESSAGES)).toBe(true);
    expect(isStreamCompatible(EndpointType.GOOGLE_GEMINI)).toBe(true);
    expect(isStreamCompatible(EndpointType.OLLAMA_CHAT)).toBe(true);
  });

  // info 未知端点类型应返回 false
  it('should return false for unknown endpoint type', () => {
    expect(isStreamCompatible('unknown' as EndpointType)).toBe(false);
  });
});

describe('getChatCompletionPath', () => {
  // info 应返回各端点类型对应的路径
  it('should return correct path for each endpoint type', () => {
    expect(getChatCompletionPath(EndpointType.OPENAI_CHAT_COMPLETIONS)).toBe('chat/completions');
    expect(getChatCompletionPath(EndpointType.OPENAI_RESPONSES)).toBe('responses');
    expect(getChatCompletionPath(EndpointType.ANTHROPIC_MESSAGES)).toBe('v1/messages');
    expect(getChatCompletionPath(EndpointType.GOOGLE_GEMINI)).toBe('v1/models');
    expect(getChatCompletionPath(EndpointType.OLLAMA_CHAT)).toBe('api/chat');
  });

  // info 未知端点类型应返回默认路径
  it('should return default path for unknown endpoint type', () => {
    expect(getChatCompletionPath('unknown' as EndpointType)).toBe('chat/completions');
  });
});