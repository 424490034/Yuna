// info 本地模型网关共享纯函数单测
import {
  buildLocalModelGatewayAddress,
  buildLocalModelGatewayBaseUrl,
  formatLocalModelGatewayHost,
  getLocalModelGatewayProtocolPath,
  isLocalModelGatewayProtocol,
  normalizeLocalModelGatewayProtocol,
  pickLocalModelGatewayPort,
  resolveDefaultGatewayProtocol,
} from '../localModelGateway';

// info 底层供应商协议到入站协议默认映射
describe('resolveDefaultGatewayProtocol', () => {
  it('maps provider protocols to inbound gateway protocols', () => {
    expect(resolveDefaultGatewayProtocol('anthropic-messages')).toBe('anthropic-messages');
    expect(resolveDefaultGatewayProtocol('openai-responses')).toBe('openai-responses');
    expect(resolveDefaultGatewayProtocol('google-gemini')).toBe('gemini');
    expect(resolveDefaultGatewayProtocol('openai-completions')).toBe('openai-chat');
  });

  it('falls back to openai chat for missing or unknown protocols', () => {
    expect(resolveDefaultGatewayProtocol(undefined)).toBe('openai-chat');
    expect(resolveDefaultGatewayProtocol(null)).toBe('openai-chat');
    expect(resolveDefaultGatewayProtocol('unknown')).toBe('openai-chat');
  });
});

// info 入站协议暴露路径
describe('getLocalModelGatewayProtocolPath', () => {
  it('returns the protocol path for each inbound protocol', () => {
    expect(getLocalModelGatewayProtocolPath('anthropic-messages')).toBe('/v1/messages');
    expect(getLocalModelGatewayProtocolPath('openai-chat')).toBe('/v1/chat/completions');
    expect(getLocalModelGatewayProtocolPath('openai-responses')).toBe('/v1/responses');
    expect(getLocalModelGatewayProtocolPath('gemini')).toBe('/v1beta');
  });
});

// info 地址拼装
describe('buildLocalModelGatewayAddress', () => {
  it('joins base url and protocol path', () => {
    expect(buildLocalModelGatewayBaseUrl('127.0.0.1', 23400)).toBe('http://127.0.0.1:23400');
    expect(buildLocalModelGatewayAddress('192.168.1.8', 23401, 'openai-chat')).toBe(
      'http://192.168.1.8:23401/v1/chat/completions',
    );
  });

  it('brackets IPv6 hosts', () => {
    expect(formatLocalModelGatewayHost('::1')).toBe('[::1]');
    expect(buildLocalModelGatewayBaseUrl('::1', 23400)).toBe('http://[::1]:23400');
  });
});

// info 协议合法性
describe('local model gateway protocol guards', () => {
  it('accepts known protocols and normalizes unknown ones', () => {
    expect(isLocalModelGatewayProtocol('gemini')).toBe(true);
    expect(isLocalModelGatewayProtocol('nope')).toBe(false);
    expect(normalizeLocalModelGatewayProtocol('nope')).toBe('openai-chat');
  });
});

// info 端口递增挑选
describe('pickLocalModelGatewayPort', () => {
  it('skips used ports from the base port', () => {
    expect(pickLocalModelGatewayPort(new Set())).toBe(23400);
    expect(pickLocalModelGatewayPort(new Set([23400, 23401]))).toBe(23402);
  });

  it('honors a custom base port', () => {
    expect(pickLocalModelGatewayPort(new Set([24000]), 24000)).toBe(24001);
  });
});
