/**
 * A13 五常量 sink 校准测试 — 统一截断核心与项目既有 sink 常量逐项核对
 *
 * 判据（蓝本 streaming-output.ts 五常量）：
 * - 内联三限（3000 行/50KB/512 列）由 toolOutputTruncateCore 权威承载；
 * - artifact 落盘 sink（16MiB 上限/3MiB head）与 ide/chat/artifactOverflowCore 一致；
 * - run_command 截断消费统一核心的行/字节双口径（头 20% + 尾 80%、3000 行上限）。
 */
import {
  DEFAULT_ARTIFACT_CAPPING,
  DEFAULT_ARTIFACT_HEAD_BYTES,
  DEFAULT_ARTIFACT_MAX_BYTES,
} from '../../ide/chat/artifactOverflowCore';
import { COMMAND_MAX_LINES, truncateCommandOutput } from '../../ide/chat/shellCommandCore';
import {
  ARTIFACT_DEFAULT_HEAD_BYTES,
  ARTIFACT_DEFAULT_MAX_BYTES,
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_COLUMN,
  DEFAULT_MAX_LINES,
  truncateHead,
} from '../toolOutputTruncateCore';

describe('A13 五常量 sink 校准', () => {
  it('artifact sink：统一核心常量与既有 artifactOverflowCore 逐项一致（16MiB/3MiB）', () => {
    expect(ARTIFACT_DEFAULT_MAX_BYTES).toBe(DEFAULT_ARTIFACT_MAX_BYTES);
    expect(ARTIFACT_DEFAULT_HEAD_BYTES).toBe(DEFAULT_ARTIFACT_HEAD_BYTES);
    expect(DEFAULT_ARTIFACT_CAPPING.maxBytes).toBe(ARTIFACT_DEFAULT_MAX_BYTES);
    expect(DEFAULT_ARTIFACT_CAPPING.headBytes).toBe(ARTIFACT_DEFAULT_HEAD_BYTES);
  });

  it('内联三限常量为权威口径（3000 行/50KB/512 列）', () => {
    expect(DEFAULT_MAX_LINES).toBe(3000);
    expect(DEFAULT_MAX_BYTES).toBe(50 * 1024);
    expect(DEFAULT_MAX_COLUMN).toBe(512);
  });

  it('run_command 截断接线：行上限与统一核心缺省一致（3000 行）', () => {
    expect(COMMAND_MAX_LINES).toBe(DEFAULT_MAX_LINES);
  });
});

describe('run_command 输出截断走统一核心（行/字节双口径）', () => {
  it('短输出原样返回', () => {
    expect(truncateCommandOutput('ok')).toBe('ok');
  });

  it('超限输出：头尾整行保留 + 中段省略提示', () => {
    const lines = Array.from({ length: 20000 }, (_, i) => `out-${i}`).join('\n');
    const out = truncateCommandOutput(lines);
    expect(out).toContain('out-0');
    expect(out).toContain('out-19999');
    expect(out).toContain('middle');
    expect(out).toContain('omitted');
    // info 整行保留：窗口内不出现半行
    expect(out).toContain('out-1\n');
  });

  it('巨型单行：字节窗回退仍保头尾', () => {
    const giant = `HEAD-MARK${'x'.repeat(300_000)}TAIL-MARK`;
    const out = truncateCommandOutput(giant);
    expect(out.startsWith('HEAD-MARK')).toBe(true);
    expect(out).toContain('TAIL-MARK');
    expect(out).toContain('middle');
  });

  it('行保持窗口与统一核心行为一致（20% 头窗整行边界）', () => {
    const content = 'aaa\nbbb\nccc\nddd\neee';
    const window = truncateHead(content, { maxBytes: 7, maxLines: 1000 });
    // info "aaa\nbbb" = 7 字节恰达预算，第三行放不下
    expect(window.content).toBe('aaa\nbbb');
    expect(window.outputBytes).toBe(7);
  });
});
