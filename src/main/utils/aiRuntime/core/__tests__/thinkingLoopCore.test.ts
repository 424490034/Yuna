/**
 * @jest-environment node
 */
// info thinkingLoopCore / thinkingLoopDetectorCore / geminiHeaderRunCore 单元测试
import {
  THINKING_LOOP_ERROR_MARKER,
  buildThinkingLoopError,
  detectExactSuffixCycle,
} from '../thinkingLoopCore';
import { ThinkingLoopDetector } from '../thinkingLoopDetectorCore';
import {
  GEMINI_HEADER_RUNAWAY_THRESHOLD,
  GeminiHeaderRunDetector,
  isReasoningSummaryHeader,
} from '../geminiHeaderRunCore';

describe('detectExactSuffixCycle', () => {
  it('识别短周期精确后缀环', () => {
    const result = detectExactSuffixCycle('ab'.repeat(120));
    expect(result).not.toBeNull();
    expect(result?.[0]).toBe('ab');
    expect(result?.[1]).toBe(120);
  });

  it('非重复短文本返回 null', () => {
    expect(detectExactSuffixCycle('the model keeps thinking about this problem')).toBeNull();
  });

  it('标点环达长环字符量级命中', () => {
    const result = detectExactSuffixCycle('?!'.repeat(512));
    expect(result).not.toBeNull();
    expect(result?.[0]).toBe('?!');
  });

  it('中文标点环达长环字符量级命中', () => {
    const result = detectExactSuffixCycle('。'.repeat(1024));
    expect(result).not.toBeNull();
    expect(result?.[0]).toBe('。。');
  });

  it('标点环未达 1024 字符不触发（省略号/分隔线防线）', () => {
    expect(detectExactSuffixCycle('?!'.repeat(511))).toBeNull();
    expect(detectExactSuffixCycle('。'.repeat(1023))).toBeNull();
    expect(detectExactSuffixCycle(`${'-'.repeat(60)}\n`.repeat(3))).toBeNull();
  });

  it('数字串不拦截（零填充/字面量属正常输出）', () => {
    expect(detectExactSuffixCycle('1'.repeat(2000))).toBeNull();
    expect(detectExactSuffixCycle('0'.repeat(2000))).toBeNull();
  });

  it('空白与数字空白混合不拦截', () => {
    expect(detectExactSuffixCycle(' '.repeat(2000))).toBeNull();
    expect(detectExactSuffixCycle('12 '.repeat(500))).toBeNull();
  });

  it('标点空白混合环达量级命中（同一空白模式无限重复）', () => {
    expect(detectExactSuffixCycle('= '.repeat(600))).not.toBeNull();
  });
});

describe('ThinkingLoopDetector', () => {
  it('精确后缀环命中返回原因', () => {
    const detector = new ThinkingLoopDetector();
    expect(detector.push('xy'.repeat(200))).toContain('repeated an exact');
  });

  it('近重复段落簇命中', () => {
    const paragraph =
      'the quick brown fox jumps over the lazy dog while thinking about the next step carefully now';
    const detector = new ThinkingLoopDetector();
    let hit: string | null = null;
    for (let i = 0; i < 10 && !hit; i++) {
      hit = detector.push(`${paragraph}\n\n`);
    }
    expect(hit).toContain('near-identical segments');
  });

  it('进展词表停滞命中（同词袋乱序、无新锚点）', () => {
    // info 同一词袋的伪随机排列：词汇全复用（低新词率）但 trigram 几乎不重叠，绕过近重复检测
    const bag = Array.from({ length: 40 }, (_, i) => `kw${i}x`);
    const permute = (seed: number): string[] => {
      const arr = [...bag];
      let state = seed * 2_654_435_761 + 1;
      for (let i = arr.length - 1; i > 0; i--) {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
        const j = state % (i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };
    const detector = new ThinkingLoopDetector();
    let hit: string | null = null;
    for (let i = 0; i < 12 && !hit; i++) {
      hit = detector.push(`${permute(i + 1).join(' ')}\n\n`);
    }
    expect(hit).toContain('low-information segments');
  });

  it('关闭语义启发式后仍检测精确后缀环（exact 始终启用）', () => {
    const detector = new ThinkingLoopDetector(false);
    expect(detector.push('xy'.repeat(200))).toContain('repeated an exact');
  });

  it('空增量返回 null', () => {
    expect(new ThinkingLoopDetector().push('')).toBeNull();
  });

  it('正文档位（shortCycle 关闭）短字母环不触发', () => {
    const detector = new ThinkingLoopDetector(true, { shortCycle: false });
    expect(detector.push('ab'.repeat(120))).toBeNull();
  });

  it('正文档位长字母环仍命中', () => {
    const detector = new ThinkingLoopDetector(true, { shortCycle: false });
    expect(detector.push('abc'.repeat(360))).toContain('repeated an exact');
  });

  it('正文档位下标点环仍拦截', () => {
    const detector = new ThinkingLoopDetector(true, { shortCycle: false });
    expect(detector.push('。'.repeat(1024))).toContain('repeated an exact');
  });
});

describe('GeminiHeaderRunDetector / isReasoningSummaryHeader', () => {
  it('整行 ATX 标题或整行粗体判定为摘要头', () => {
    expect(isReasoningSummaryHeader('## Examining Result Handling')).toBe(true);
    expect(isReasoningSummaryHeader('**Maintaining Momentum**')).toBe(true);
    expect(isReasoningSummaryHeader('inline **emphasis** inside prose')).toBe(false);
  });

  it('连续标题达到阈值触发一次', () => {
    const detector = new GeminiHeaderRunDetector();
    const lines = Array.from({ length: GEMINI_HEADER_RUNAWAY_THRESHOLD }, (_, i) => `## Title ${i}\n`).join('');
    expect(detector.push(lines)).toBe(true);
    expect(detector.headerCount).toBe(GEMINI_HEADER_RUNAWAY_THRESHOLD);
    // info 触发后闩锁，不再重复触发
    expect(detector.push('## More\n')).toBe(false);
  });

  it('reset 后重新装载', () => {
    const detector = new GeminiHeaderRunDetector();
    detector.push('## A\n## B\n');
    expect(detector.headerCount).toBe(2);
    detector.reset();
    expect(detector.headerCount).toBe(0);
  });
});

describe('buildThinkingLoopError', () => {
  it('合成空内容 error，消息含 stream stall', () => {
    const report = buildThinkingLoopError('detail');
    expect(report.stopReason).toBe('error');
    expect(report.content).toEqual([]);
    expect(report.errorMessage).toContain(THINKING_LOOP_ERROR_MARKER);
    expect(report.errorMessage).toContain('stream stall');
  });
});
