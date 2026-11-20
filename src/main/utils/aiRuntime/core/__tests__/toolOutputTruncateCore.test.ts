/**
 * toolOutputTruncateCore 测试 — 工具结果行/字节级截断（A13）
 *
 * 判据（蓝本 streaming-output.ts 行为断言）：
 * - 五常量：3000 行 / 50KB / 512 列 / 16MiB artifact 上限 / 3MiB head 窗口；
 * - truncateHead/truncateTail 行+字节双限：整行保留、行数先于字节触发时按行截断；
 * - truncateMiddle 头尾窗口 + 省略标记，组合体不超预算；
 * - truncateLineBytes 512 字节列上限（预留省略标记字节、多字节边界不劈开）；
 * - enforceInlineByteCap 最终防线：头 60% + 尾 25% + artifact footer；
 * - artifact://<id> footer 文案逐字等价；
 * - UTF-8 多字节边界截断不产生 replacement 字符。
 */
import {
  ARTIFACT_DEFAULT_HEAD_BYTES,
  ARTIFACT_DEFAULT_MAX_BYTES,
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_COLUMN,
  DEFAULT_MAX_LINES,
  enforceInlineByteCap,
  formatArtifactFooter,
  formatMiddleElisionMarker,
  truncateHead,
  truncateHeadBytes,
  truncateLineBytes,
  truncateMiddle,
  truncateTail,
  truncateTailBytes,
} from '../toolOutputTruncateCore';

describe('截断常量（蓝本五常量口径）', () => {
  it('3000 行 / 50KB / 512 列 / 16MiB / 3MiB 逐项核对', () => {
    expect(DEFAULT_MAX_LINES).toBe(3000);
    expect(DEFAULT_MAX_BYTES).toBe(50 * 1024);
    expect(DEFAULT_MAX_COLUMN).toBe(512);
    expect(ARTIFACT_DEFAULT_MAX_BYTES).toBe(16 * 1024 * 1024);
    expect(ARTIFACT_DEFAULT_HEAD_BYTES).toBe(3 * 1024 * 1024);
  });
});

describe('truncateHead 行+字节双限', () => {
  it('未超限时原样返回并标注未截断', () => {
    const r = truncateHead('a\nb\nc');
    expect(r.truncated).toBe(false);
    expect(r.content).toBe('a\nb\nc');
    expect(r.totalLines).toBe(3);
  });

  it('行数超限：保留前 N 行整行（不劈开行）', () => {
    const content = Array.from({ length: 10 }, (_, i) => `line${i + 1}`).join('\n');
    const r = truncateHead(content, { maxLines: 3, maxBytes: 1000 });
    expect(r.truncated).toBe(true);
    expect(r.truncatedBy).toBe('lines');
    expect(r.content).toBe('line1\nline2\nline3');
    expect(r.outputLines).toBe(3);
  });

  it('字节超限：按字节截断且不劈开行', () => {
    const content = 'aaaa\nbbbb\ncccc';
    const r = truncateHead(content, { maxLines: 100, maxBytes: 9 });
    expect(r.truncated).toBe(true);
    expect(r.truncatedBy).toBe('bytes');
    // info "aaaa\nbbbb" 恰 9 字节（含分隔符），第三行放不下
    expect(r.content).toBe('aaaa\nbbbb');
    expect(r.outputBytes).toBe(9);
  });

  it('首行超字节上限：空内容 + firstLineExceedsLimit 标记', () => {
    const r = truncateHead('x'.repeat(100), { maxLines: 10, maxBytes: 10 });
    expect(r.content).toBe('');
    expect(r.firstLineExceedsLimit).toBe(true);
    expect(r.truncatedBy).toBe('bytes');
  });

  it('多字节内容按 UTF-8 字节计（中文三字节）', () => {
    // info 每行 3 个中文字符 = 9 字节；预算 9 字节装下首行后，第二行含分隔符放不下
    const content = '中文行\n中文二\n中文三';
    const r = truncateHead(content, { maxLines: 100, maxBytes: 9 });
    expect(r.content).toBe('中文行');
    expect(r.outputBytes).toBe(9);
  });
});

describe('truncateTail 行+字节双限', () => {
  it('未超限时原样返回', () => {
    const r = truncateTail('a\nb');
    expect(r.truncated).toBe(false);
    expect(r.content).toBe('a\nb');
  });

  it('行数超限：保留后 N 行整行', () => {
    const content = Array.from({ length: 10 }, (_, i) => `line${i + 1}`).join('\n');
    const r = truncateTail(content, { maxLines: 2, maxBytes: 1000 });
    expect(r.truncated).toBe(true);
    expect(r.content).toBe('line9\nline10');
    expect(r.outputLines).toBe(2);
  });

  it('字节超限：保留尾部窗口', () => {
    const content = 'aaaa\nbbbb\ncccc';
    const r = truncateTail(content, { maxLines: 100, maxBytes: 9 });
    expect(r.truncated).toBe(true);
    expect(r.truncatedBy).toBe('bytes');
    expect(r.content).toBe('bbbb\ncccc');
    expect(r.outputBytes).toBe(9);
  });
});

describe('truncateMiddle 头尾窗口', () => {
  it('未超限时原样返回', () => {
    const r = truncateMiddle('a\nb\nc');
    expect(r.truncated).toBe(false);
    expect(r.content).toBe('a\nb\nc');
  });

  it('超限时头尾保留中段省略并带标记', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `row${i + 1}`).join('\n');
    const r = truncateMiddle(lines, { maxLines: 10, maxBytes: 1000 });
    expect(r.truncated).toBe(true);
    expect(r.truncatedBy).toBe('middle');
    expect(r.content).toContain('row1');
    expect(r.content).toContain('row100');
    expect(r.content).not.toContain('row50');
    expect(r.elidedLines).toBeGreaterThan(0);
    expect(r.content).toContain('[…');
  });

  it('组合体不超字节预算（含标记）', () => {
    const content = Array.from({ length: 200 }, (_, i) => `x${i}`).join('\n');
    const r = truncateMiddle(content, { maxLines: 1000, maxBytes: 200 });
    expect(r.truncated).toBe(true);
    expect(Buffer.byteLength(r.content, 'utf8')).toBeLessThanOrEqual(200 + 64);
  });

  it('省略标记按省略量选择行数或字节口径', () => {
    expect(formatMiddleElisionMarker(5, 1200)).toBe('[…5ln elided…]');
    expect(formatMiddleElisionMarker(0, 800)).toBe('[…800B elided…]');
    expect(formatMiddleElisionMarker(1, 800)).toBe('[…800B elided…]');
  });
});

describe('truncateLineBytes 列上限（512 字节）', () => {
  it('未超限原样返回', () => {
    expect(truncateLineBytes('short line')).toEqual({ text: 'short line', wasTruncated: false });
  });

  it('超限截断并附省略号（预留 3 字节标记）', () => {
    const line = 'a'.repeat(600);
    const r = truncateLineBytes(line);
    expect(r.wasTruncated).toBe(true);
    expect(Buffer.byteLength(r.text, 'utf8')).toBe(512);
    expect(r.text.endsWith('…')).toBe(true);
    expect(r.text.startsWith('a'.repeat(509))).toBe(true);
  });

  it('多字节边界不劈开（中文按字符边界截断）', () => {
    // info 512 字节恰为 170 个中文字符 + 2 字节余量；截断必须落在字符边界
    const line = '中'.repeat(600);
    const r = truncateLineBytes(line, 512);
    expect(r.wasTruncated).toBe(true);
    expect(r.text.endsWith('…')).toBe(true);
    // info 不产生半字符：全文可无损回读
    expect(Buffer.byteLength(r.text, 'utf8')).toBeLessThanOrEqual(512);
    expect(r.text).not.toContain('\uFFFD');
    // info 首字符完整保留
    expect(r.text.startsWith('中')).toBe(true);
  });

  it('自定义列上限生效（预留 3 字节省略标记）', () => {
    const r = truncateLineBytes('abcdef', 4);
    expect(r.wasTruncated).toBe(true);
    // info 头窗 1 字节 + 省略号 3 字节 = 4 字节（总长不超预算）
    expect(Buffer.byteLength(r.text, 'utf8')).toBe(4);
    expect(r.text).toBe('a…');
  });
});

describe('truncateHeadBytes / truncateTailBytes 字节窗口', () => {
  it('字节截断落在 UTF-8 边界（多字节字符不劈开）', () => {
    const text = '中文'.repeat(300);
    const head = truncateHeadBytes(text, 10);
    expect(head.bytes).toBeLessThanOrEqual(10);
    expect(head.text).not.toContain('\uFFFD');
    const tail = truncateTailBytes(text, 10);
    expect(tail.bytes).toBeLessThanOrEqual(10);
    expect(tail.text).not.toContain('\uFFFD');
  });

  it('预算内原样返回', () => {
    expect(truncateHeadBytes('abc', 10)).toEqual({ text: 'abc', bytes: 3 });
    expect(truncateTailBytes('abc', 10)).toEqual({ text: 'abc', bytes: 3 });
  });
});

describe('enforceInlineByteCap 最终防线', () => {
  it('预算内原样返回', async () => {
    expect(await enforceInlineByteCap('small')).toBe('small');
  });

  it('超限头尾保留 + 省略标记（行边界截断）', async () => {
    const lines = Array.from({ length: 500 }, (_, i) => `data-${i}`).join('\n');
    const out = await enforceInlineByteCap(lines, { maxBytes: 2000 });
    expect(Buffer.byteLength(out, 'utf8')).toBeLessThan(Buffer.byteLength(lines, 'utf8'));
    expect(out).toContain('[…');
    expect(out).toContain('B elided…]');
    // info 头尾都在
    expect(out).toContain('data-0');
    expect(out).toContain('data-499');
  });

  it('超限且提供 artifact 保存回调：追加 [raw output: artifact://<id>] footer', async () => {
    const lines = Array.from({ length: 500 }, (_, i) => `data-${i}`).join('\n');
    let saved = '';
    const out = await enforceInlineByteCap(lines, {
      maxBytes: 2000,
      saveArtifact: (full) => {
        saved = full;
        return '7';
      },
    });
    expect(saved).toBe(lines);
    expect(out).toContain('[raw output: artifact://7]');
    expect(formatArtifactFooter('7')).toBe('[raw output: artifact://7]');
  });

  it('saveArtifact 返回 undefined 时无 footer（落盘失败的诚实降级）', async () => {
    const lines = Array.from({ length: 500 }, (_, i) => `data-${i}`).join('\n');
    const out = await enforceInlineByteCap(lines, {
      maxBytes: 2000,
      saveArtifact: () => undefined,
    });
    expect(out).not.toContain('artifact://');
  });

  it('输出行边界截断不劈开行（首尾为完整行文本）', async () => {
    const lines = Array.from({ length: 200 }, (_, i) => `line-${i}`).join('\n');
    const out = await enforceInlineByteCap(lines, { maxBytes: 1000 });
    const outLines = out.split('\n');
    // info 首行与尾行均为完整源行（或含省略标记行）
    expect(outLines[0]).toBe('line-0');
    expect(outLines[outLines.length - 1]).toBe('line-199');
  });
});

describe('与 token 预算体系边界（toolResultEviction 串联不重复截断）', () => {
  it('物理截断层只按行/字节收敛，不触碰 token 口径', () => {
    // info 物理层输出仍可能很大（50KB 上限远高于 token 层驱逐门槛 512 token），
    // info 串联顺序 = 物理截断先行（工具结果边界）→ token 预算层后行（压缩前），
    // info 两层各自独立判定，物理层不预判 token 结果
    const content = 'x'.repeat(DEFAULT_MAX_BYTES + 1);
    const r = truncateMiddle(content, {});
    expect(r.truncated).toBe(true);
    expect(Buffer.byteLength(r.content, 'utf8')).toBeLessThanOrEqual(DEFAULT_MAX_BYTES + 64);
  });
});
