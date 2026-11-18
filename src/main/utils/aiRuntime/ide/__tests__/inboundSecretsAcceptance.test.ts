/**
 * @jest-environment node
 */
/**
 * 入站凭据还原与流式半截脱敏验收（R9）
 *
 * 验证 assistant/摘要可还原、user/tool 消息不被替换，以及跨帧前缀整体遮蔽。
 */
import { describe, expect, it } from '@jest/globals';

import {
  restoreInboundMessages,
  type InboundMessageLike,
} from '../../core/secrets/messageTransformCore';
import { createStreamingPrefixRedactor } from '../../core/secrets/streamingPrefixRedactCore';
import {
  collectSecretEntries,
  redactSecrets,
  secretPlaceholder,
} from '../chat/secretsRedactCore';

describe('R9 入站还原与流式半截脱敏', () => {
  it('assistant 与摘要可还原，user/tool 消息不被替换', () => {
    const entries = collectSecretEntries(['sk-live-abcdefghijklmnopqrst'], 'provider-key');
    const placeholder = secretPlaceholder('provider-key');
    const outbound = redactSecrets(
      `密钥 ${entries[0]!.value} 已配置；再次 ${entries[0]!.value}`,
      entries,
    );
    expect(outbound.redactedCount).toBe(2);
    expect(outbound.text).not.toContain('sk-live-');
    expect(outbound.text).toContain(placeholder);

    const messages: InboundMessageLike[] = [
      { role: 'assistant', content: outbound.text },
      {
        role: 'system',
        content: '摘要',
        meta: { compaction: { level: 'summary', displaySummary: outbound.text } },
      },
      { role: 'user', content: outbound.text },
      { role: 'tool', content: outbound.text },
    ];
    const restored = restoreInboundMessages(messages, (text) =>
      text.split(placeholder).join(entries[0]!.value),
    );
    expect(restored[0]?.content).toContain('sk-live-abcdefghijklmnopqrst');
    expect(
      (restored[1]?.meta?.compaction as { displaySummary?: string }).displaySummary,
    ).toContain('sk-live-abcdefghijklmnopqrst');
    expect(restored[2]).toBe(messages[2]);
    expect(restored[3]).toBe(messages[3]);
  });

  it('流式输出跨帧的半截前缀被遮蔽且不误伤普通文本', () => {
    const redactor = createStreamingPrefixRedactor();
    expect(redactor.push('路径 C:\\work 与 sk-abc')).toBe('路径 C:\\work 与 ***');
    expect(redactor.push('def 结束')).toBe(' 结束');
    expect(redactor.push('普通 token 文本')).toBe('普通 token 文本');
    expect(redactor.flush()).toBe('');
  });
});
