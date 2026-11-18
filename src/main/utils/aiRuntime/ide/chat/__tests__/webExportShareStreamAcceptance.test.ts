/**
 * @jest-environment node
 */
/**
 * 联网/导出/分享/流规则扩展包验收（G10）
 *
 * 真实网页走可开关的联网用例（YUNA_WEB_E2E=1 时执行）；其余链路覆盖
 * 失败搜索源归并、分享脱敏与加密封装、TTSR 流中阻断与纠正后续跑。
 */
import { describe, expect, it } from '@jest/globals';
import {
  dedupeByNormalUrl,
  mergeSearchSettled,
  type MultiSourceProviderResult,
} from '../../../../ai/tools/openclaw/web/multiSourceSearchCore';
import { extractWithReaderChain } from '../../../../ai/tools/openclaw/webFetch/readerPipeline';
import { createSharePackage, readSharePackage } from '../../share/sharePackageCore';
import { SharePackageError } from '../../share/sharePackageError';
import type { ShareSnapshot } from '../../share/shareTypes';
import {
  createTtsrStreamCoordinator,
  type TtsrStreamTelemetryEvent,
} from '../streamRules/ttsrStreamCoordinator';
/** 联网用例开关（默认跳过，避免离线环境误报） */
const LIVE_ENABLED = process.env.YUNA_WEB_E2E === '1';
/** 联网用例分组 */
const liveDescribe = LIVE_ENABLED ? describe : describe.skip;
/** 搜索源结果样例 */
interface SearchHit {
  /** 结果地址 */
  url: string;
  /** 展示标题 */
  title: string;
}
describe('G10 真实网页与失败源', () => {
  liveDescribe('真实网页抓取', () => {
    it('抓取 example.com 并产出可读正文', async () => {
      const response = await fetch('https://example.com', {
        redirect: 'follow',
        signal: AbortSignal.timeout(15_000),
      });
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html.length).toBeGreaterThan(100);
      const result = await extractWithReaderChain({
        url: 'https://example.com',
        html,
        extractMode: 'markdown',
        readabilityEnabled: true,
        firecrawlEnabled: false,
        siteReadersEnabled: true,
        overallTimeoutMs: 10_000,
      });
      expect(['site', 'readability', 'basic', 'plain']).toContain(result.method);
      expect(result.text.toLowerCase()).toContain('example');
      expect(result.attempts.length).toBeGreaterThan(0);
    }, 30_000);
  });

  it('单源失败不阻断结果合并，重复地址去重', async () => {
    const settled = await Promise.allSettled<MultiSourceProviderResult<SearchHit>>([
      Promise.resolve({
        providerId: 'alpha',
        results: [
          { url: 'https://Example.com/a', title: 'A' },
          { url: 'https://example.com/b', title: 'B' },
        ],
      }),
      Promise.reject(new Error('额度已用尽')),
      Promise.resolve({ providerId: 'gamma', results: [{ url: 'https://EXAMPLE.com/a', title: 'A' }] }),
    ]);
    const merged = mergeSearchSettled(settled);
    expect(merged.errors).toEqual(['额度已用尽']);
    expect(merged.providerIds).toEqual(['alpha', 'gamma']);
    const deduped = dedupeByNormalUrl(merged.results);
    expect(deduped.map((item) => item.url)).toEqual([
      'https://Example.com/a',
      'https://example.com/b',
    ]);
  });
});

/** 分享快照样例（含多类敏感值） */
function makeShareSnapshot(): ShareSnapshot {
  return {
    schema: 'yuna-session-share',
    schemaVersion: 1,
    title: '排查 ghp_abcdefghijklmnopqrstuvwxyz0123',
    createdAt: 1_700_000_000_000,
    context: {
      cwd: 'C:\\Users\\alice\\work\\secret-project',
      hostname: '10.20.30.40',
      username: 'alice',
      urls: ['https://bob:pass@internal.example.com/path?token=abc123&keep=1'],
    },
    messages: [
      {
        role: 'user',
        content: '请检查 sk-abcdefghijklmnopqrstuvwx 是否可用',
        toolArguments: {
          apiKey: 'plain-secret-value',
          path: 'C:\\Users\\alice\\work\\secret-project\\src\\index.ts',
          url: 'http://192.168.1.9:8080/debug?api_key=secret',
          host: 'localhost',
          user: 'alice',
        },
        toolResult: 'Bearer abcdefghijklmnopqrstuvwxyz012345',
        providerPayload: { opaque: true },
      },
    ],
    opaque: { raw: 'must-drop' },
  };
}

describe('G10 分享脱敏与封装', () => {
  it('默认类型化脱敏并丢弃 opaque 载荷，加密包可正确回读', () => {
    const snapshot = makeShareSnapshot();
    const result = createSharePackage(snapshot, { passphrase: 'open-sesame' });
    expect(result.encrypted).toBe(true);
    expect(result.counts).toMatchObject({
      secrets: expect.any(Number),
      urls: expect.any(Number),
      hostnames: expect.any(Number),
      usernames: expect.any(Number),
      paths: expect.any(Number),
    });
    expect(result.counts.secrets).toBeGreaterThanOrEqual(3);
    expect(result.text).not.toContain('ghp_');
    expect(result.text).not.toContain('plain-secret-value');
    expect(result.snapshot.opaque).toBeUndefined();
    expect(result.snapshot.messages[0]?.providerPayload).toBeUndefined();
    expect(result.snapshot.messages[0]?.toolArguments?.apiKey).toBe('[secret]');

    const reopened = readSharePackage(result.text, { passphrase: 'open-sesame' });
    expect(reopened.encrypted).toBe(true);
    expect(reopened.snapshot.context.hostname).toMatch(/^host-[a-f0-9]{8}$/);
    expect(reopened.snapshot.context.username).toMatch(/^user-[a-f0-9]{8}$/);
    expect(reopened.snapshot.context.urls?.[0]).not.toContain('bob:pass');
    expect(reopened.snapshot.context.urls?.[0]).toContain('token=[secret]');
    expect(reopened.snapshot.context.urls?.[0]).toContain('keep=1');
    expect(reopened.snapshot.messages[0]?.toolResult).not.toContain('abcdefghijklmnop');
    expect(reopened.snapshot.context.cwd).not.toContain('alice');
  });

  it('错误口令与篡改载荷返回稳定错误码', () => {
    const result = createSharePackage(makeShareSnapshot(), { passphrase: 'right-pass' });
    expect(() => readSharePackage(result.text, { passphrase: 'wrong-pass' })).toThrow(
      SharePackageError,
    );
    try {
      readSharePackage(result.text, { passphrase: 'wrong-pass' });
    } catch (error) {
      expect((error as SharePackageError).code).toBe('DECRYPT_FAILED');
    }
    const lines = result.text.split('\n');
    const tampered = `${lines[0]}\n${lines[1].slice(0, -4)}AAAA\n${lines[2]}`;
    try {
      readSharePackage(tampered, { passphrase: 'right-pass' });
      throw new Error('篡改包不应通过校验');
    } catch (error) {
      expect((error as SharePackageError).code).toBe('CHECKSUM_MISMATCH');
    }
  });
});

describe('G10 TTSR 阻断与续跑', () => {
  it('命中中断规则时阻断输出并给出纠正指令', () => {
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [
          {
            name: 'no-unsafe',
            pattern: 'UNSAFE',
            action: 'interrupt',
            correction: '请改为安全表述',
          },
        ],
      },
    });
    const blocked = coordinator.push({
      streamKey: 'turn-1',
      source: 'text',
      delta: '前缀UNSAFE后缀',
    });
    expect(blocked.interrupt).toBe(true);
    expect(blocked.text).toBe('前缀');
    expect(blocked.interruptCorrection).toContain('请改为安全表述');
  });

  it('纠正后续跑：同规则不再重复中断，后续文本正常下发', () => {
    const events: TtsrStreamTelemetryEvent[] = [];
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [
          {
            name: 'no-unsafe',
            pattern: 'UNSAFE',
            action: 'interrupt',
            correction: '请改为安全表述',
          },
        ],
      },
      onTelemetry: (event) => events.push(event),
    });
    expect(
      coordinator.push({ streamKey: 'turn-1', source: 'text', delta: 'UNSAFE' }).interrupt,
    ).toBe(true);
    coordinator.resetStream('turn-1');

    const resumed = coordinator.push({
      streamKey: 'turn-1',
      source: 'text',
      delta: '安全内容 UNSAFE',
      final: true,
    });
    expect(resumed.interrupt).toBe(false);
    expect(resumed.text).toBe('安全内容 UNSAFE');
    expect(events.some((event) => event.kind === 'repeat_suppressed')).toBe(true);
    expect(coordinator.getStats().matches).toBe(1);
  });

  it('跨增量替换在真正下发前生效', () => {
    const coordinator = createTtsrStreamCoordinator({
      config: {
        enabled: true,
        rules: [
          {
            name: 'replace-key',
            pattern: 'sk-live-[A-Za-z0-9]{6}',
            action: 'replace',
            replacement: '[secret]',
          },
        ],
      },
    });
    const first = coordinator.push({ streamKey: 's', source: 'text', delta: '钥匙 sk-li' });
    const second = coordinator.push({
      streamKey: 's',
      source: 'text',
      delta: 've-ABC123 结束',
      final: true,
    });
    expect(first.text).toBe('');
    expect(second.text).toBe('钥匙 [secret] 结束');
    expect(coordinator.getStats().replacements).toBe(1);
  });
});
