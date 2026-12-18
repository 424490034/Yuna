/**
 * providerImageCountBudgetCore 单测 — 图片条数预算轴
 *
 * 锁定四组语义：条数预算表逐 provider 数值、条数剔除保最新剔最旧（含最新
 * user/工具结果图片保护）、assistant 输出图片不计条数、字节/条数两轴独立
 * 判定且剔除后相互复核收敛。
 */
import { GLOBAL_IMAGE_COUNT_FLOOR, resolveImageCountBudget } from '../providerImageCountBudgetCore';
import {
  GLOBAL_REQUEST_BODY_BYTE_LIMIT,
  REQUEST_ENVELOPE_BYTES,
  clampMessagesToImageBodyBudget,
  type ImageBudgetMessageLike,
  type ProviderImageBudgetIdentity,
} from '../providerImageBudgetCore';
import {
  bareToolResultPart,
  imagePart,
  messageImageCount,
  textPart,
  toolResultPart,
  totalImageBytes,
  totalImageCount,
} from './helpers/providerImageBudgetTestUtils';

/** anthropic 官方端点地址 */
const OFFICIAL_ANTHROPIC = 'https://api.anthropic.com/v1';

describe('resolveImageCountBudget（条数预算表）', () => {
  it.each([
    ['claude-opus-4-5', 100],
    ['claude-sonnet-4-5', 100],
    ['claude-haiku-4-5', 100],
    ['claude-opus-45', 100],
    ['claude-3-5-sonnet-20241022', 100],
    ['claude-4-sonnet', 100],
    ['claude-opus-4-6', 600],
    ['claude-opus-46', 600],
    ['claude-opus-5-5', 600],
  ])('anthropic 官方端点 %s：%d 张（4.6 前窄窗 100，折叠两位版本同判）', (modelId, budget) => {
    const identity: ProviderImageBudgetIdentity = {
      vendorId: 'anthropic',
      apiProtocol: 'anthropic-messages',
      baseUrl: OFFICIAL_ANTHROPIC,
      modelId,
    };
    expect(resolveImageCountBudget(identity, true)).toBe(budget);
  });

  it('anthropic 自定义网关保留通用档 90；官方端点无 modelId 按现代档 600', () => {
    const gateway: ProviderImageBudgetIdentity = {
      vendorId: 'anthropic',
      baseUrl: 'https://claude-proxy.example.com/v1',
      modelId: 'claude-opus-4-5',
    };
    expect(resolveImageCountBudget(gateway, false)).toBe(90);
    expect(resolveImageCountBudget({ vendorId: 'anthropic' }, true)).toBe(600);
  });

  it('claude OAuth（custom + claude）与 anthropic 同表：官方 600 / 窄窗 100 / 网关 90', () => {
    const official: ProviderImageBudgetIdentity = {
      vendorId: 'custom',
      oauthProvider: 'claude',
      baseUrl: OFFICIAL_ANTHROPIC,
      modelId: 'claude-opus-5-5',
    };
    expect(resolveImageCountBudget(official, true)).toBe(600);
    expect(resolveImageCountBudget({ vendorId: 'custom', oauthProvider: 'claude', modelId: 'claude-opus-45' }, true)).toBe(100);
    expect(resolveImageCountBudget({ vendorId: 'custom', oauthProvider: 'claude', baseUrl: 'https://gw.example.com' }, false)).toBe(90);
  });

  it('codex OAuth（custom + codex）：官方 2000 / 网关 200', () => {
    expect(
      resolveImageCountBudget({ vendorId: 'custom', oauthProvider: 'codex', baseUrl: 'https://chatgpt.com/backend-api' }, true),
    ).toBe(2000);
    expect(resolveImageCountBudget({ vendorId: 'custom', oauthProvider: 'codex' }, false)).toBe(200);
  });

  it('deepseek 自有宿主 600 / 自定义网关保守档 5', () => {
    expect(resolveImageCountBudget({ vendorId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1' }, true)).toBe(600);
    expect(resolveImageCountBudget({ vendorId: 'deepseek', baseUrl: 'https://ds-proxy.example.com' }, false)).toBe(5);
  });

  it('cursor：通用 60，default 路由与 Claude 系模型降档 20', () => {
    expect(resolveImageCountBudget({ vendorId: 'cursor' }, false)).toBe(60);
    expect(resolveImageCountBudget({ vendorId: 'cursor', modelId: 'claude-opus-5-high' }, false)).toBe(20);
    expect(resolveImageCountBudget({ vendorId: 'cursor', modelId: 'default' }, false)).toBe(20);
    expect(resolveImageCountBudget({ vendorId: 'cursor', modelId: 'gpt-5.5' }, false)).toBe(60);
  });

  it('gemini-cli 200；条数无规则宿主与未知 provider 回退地板 5', () => {
    expect(GLOBAL_IMAGE_COUNT_FLOOR).toBe(5);
    expect(resolveImageCountBudget({ vendorId: 'google-gemini-cli' }, false)).toBe(200);
    expect(resolveImageCountBudget({ vendorId: 'factory-droid', baseUrl: 'https://api.factory.ai/x' }, true)).toBe(
      GLOBAL_IMAGE_COUNT_FLOOR,
    );
    expect(resolveImageCountBudget({ vendorId: 'zai' }, false)).toBe(GLOBAL_IMAGE_COUNT_FLOOR);
  });

  it('通用 custom openai-completions 网关（无 OAuth）按默认档 20 张', () => {
    const gateway = { vendorId: 'custom', apiProtocol: 'openai-completions', baseUrl: 'https://gateway.example.com/v1' };
    expect(resolveImageCountBudget(gateway, true)).toBe(20);
    expect(resolveImageCountBudget(gateway, false)).toBe(20);
    // info 其他协议与 claude/codex 专属行语义不受影响
    expect(
      resolveImageCountBudget({ vendorId: 'custom', apiProtocol: 'anthropic-messages' }, false),
    ).toBe(GLOBAL_IMAGE_COUNT_FLOOR);
    expect(
      resolveImageCountBudget(
        { vendorId: 'custom', apiProtocol: 'openai-completions', oauthProvider: 'claude', modelId: 'claude-opus-4-6' },
        true,
      ),
    ).toBe(600);
    expect(
      resolveImageCountBudget(
        { vendorId: 'custom', apiProtocol: 'openai-completions', oauthProvider: 'codex', baseUrl: 'https://chatgpt.com/backend-api' },
        true,
      ),
    ).toBe(2000);
  });
});

describe('clampMessagesToImageBodyBudget 条数轴（保最新剔最旧）', () => {
  const zaiIdentity: ProviderImageBudgetIdentity = { vendorId: 'zai' };

  it('条数超限但字节未超：最旧两张剔除，最新 5 张保留，文本全量保留', () => {
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 7 }, (_, i) => ({
      role: 'user',
      content: [textPart(`图-${i}`), imagePart(1024)],
    }));
    const clamped = clampMessagesToImageBodyBudget(messages, zaiIdentity);
    expect(clamped).not.toBe(messages);
    expect(totalImageCount(clamped)).toBe(5);
    expect(totalImageCount(messages)).toBe(7);
    for (let i = 0; i < 7; i++) {
      expect(messageImageCount(clamped[i]) > 0).toBe(i >= 2);
      expect(JSON.stringify(clamped)).toContain(`图-${i}`);
    }
  });

  it('恰好命中预算零变化：原数组引用原样返回', () => {
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 5 }, () => ({
      role: 'user',
      content: [textPart('图'), imagePart(1024)],
    }));
    expect(clampMessagesToImageBodyBudget(messages, zaiIdentity)).toBe(messages);
  });

  it('最新 user 多图与最新工具结果图片整体保护：只剔更旧的散图', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [textPart('旧一'), imagePart(100)] },
      { role: 'user', content: [textPart('旧二'), imagePart(100)] },
      { role: 'user', content: [textPart('旧三'), imagePart(100)] },
      { role: 'tool', content: [toolResultPart(100)] },
      { role: 'user', content: [textPart('最新'), imagePart(100), imagePart(100)] },
    ];
    const clamped = clampMessagesToImageBodyBudget(messages, zaiIdentity);
    expect(totalImageCount(clamped)).toBe(5);
    expect(messageImageCount(clamped[0])).toBe(0);
    expect(messageImageCount(clamped[3])).toBe(1);
    expect(messageImageCount(clamped[4])).toBe(2);
    expect(JSON.stringify(clamped)).toContain('旧一');
  });

  it('assistant 输出图片不计条数也不参与剔除', () => {
    const assistantContent = [textPart('产出'), imagePart(100), imagePart(100)];
    const five: ImageBudgetMessageLike[] = [
      ...Array.from({ length: 5 }, () => ({ role: 'user', content: [imagePart(100)] })),
      { role: 'assistant', content: assistantContent },
    ];
    expect(clampMessagesToImageBodyBudget(five, zaiIdentity)).toBe(five);
    const six: ImageBudgetMessageLike[] = [
      ...Array.from({ length: 6 }, () => ({ role: 'user', content: [imagePart(100)] })),
      { role: 'assistant', content: assistantContent },
    ];
    const clamped = clampMessagesToImageBodyBudget(six, zaiIdentity);
    expect(totalImageCount(clamped)).toBe(5);
    expect(clamped[clamped.length - 1]?.content).toBe(assistantContent);
  });

  it('工具结果 file-data 计入条数：剔最旧内层图片并补占位文本', () => {
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 6 }, () => ({
      role: 'tool',
      content: [bareToolResultPart(100)],
    }));
    const clamped = clampMessagesToImageBodyBudget(messages, zaiIdentity);
    expect(totalImageCount(clamped)).toBe(5);
    const firstPart = (clamped[0]?.content as ReadonlyArray<Record<string, unknown>>)[0];
    const firstValue = (firstPart?.output as Record<string, unknown>).value;
    expect(firstValue).toEqual([{ type: 'text', text: '[image omitted: provider image limit]' }]);
  });

  it('cursor Claude 系模型按 20 张档：25 张小图剔最旧 5 张', () => {
    const cursorIdentity: ProviderImageBudgetIdentity = { vendorId: 'cursor', modelId: 'claude-opus-5-high' };
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 25 }, (_, i) => ({
      role: 'user',
      content: [textPart(`图-${i}`), imagePart(64)],
    }));
    const clamped = clampMessagesToImageBodyBudget(messages, cursorIdentity);
    expect(totalImageCount(clamped)).toBe(20);
    expect(messageImageCount(clamped[4])).toBe(0);
    expect(messageImageCount(clamped[5])).toBe(1);
    expect(messageImageCount(clamped[24])).toBe(1);
  });
});

describe('两轴协同（字节 × 条数收敛）', () => {
  it('双超：先按字节剔除，条数复核仍超再剔至收敛', () => {
    const identity: ProviderImageBudgetIdentity = { vendorId: 'deepseek', baseUrl: 'https://ds-gateway.example.com/v1' };
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 10 }, (_, i) => ({
      role: 'user',
      content: [textPart(`图-${i}`), imagePart(5_000_000)],
    }));
    const clamped = clampMessagesToImageBodyBudget(messages, identity);
    expect(totalImageCount(clamped)).toBe(5);
    expect(totalImageBytes(clamped)).toBeLessThanOrEqual(GLOBAL_REQUEST_BODY_BYTE_LIMIT - REQUEST_ENVELOPE_BYTES);
  });

  it('字节超限但条数未超：仅字节轴剔除，最新 user 图片保留', () => {
    const identity: ProviderImageBudgetIdentity = {
      vendorId: 'factory-droid',
      baseUrl: 'https://api.factory.ai/api/llm/a',
    };
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 3 }, () => ({
      role: 'user',
      content: [imagePart(1_500_000)],
    }));
    const clamped = clampMessagesToImageBodyBudget(messages, identity);
    expect(totalImageCount(clamped)).toBe(2);
    expect(messageImageCount(clamped[0])).toBe(0);
    expect(messageImageCount(clamped[1])).toBe(1);
    expect(messageImageCount(clamped[2])).toBe(1);
  });

  it('条数剔除只减不增：剔除后字节轴保持收敛', () => {
    const identity: ProviderImageBudgetIdentity = { vendorId: 'zai' };
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 6 }, () => ({
      role: 'user',
      content: [imagePart(100)],
    }));
    const clamped = clampMessagesToImageBodyBudget(messages, identity);
    expect(totalImageCount(clamped)).toBe(5);
    expect(totalImageBytes(clamped)).toBeLessThan(totalImageBytes(messages));
  });
});
