/**
 * ttlCleanupCore 测试 — 工具产物与临时目录 TTL 清理。
 */
import { EXEMPT_DIRS, TOOL_RESULT_TTL_DAYS, TMP_TTL_DAYS, selectTtlVictims } from '../ttlCleanupCore';

describe('ttlCleanupCore TTL 清理判定', () => {
  const now = Date.parse('2026-10-21T00:00:00Z');
  const day = 24 * 60 * 60 * 1000;

  it('工具产物超过 7 天被判定清理', () => {
    const victims = selectTtlVictims(
      [{ path: '.yuna/local/tool-results/thread-1/a.txt', mtimeMs: now - 8 * day }],
      now,
    );
    expect(victims).toHaveLength(1);
  });

  it('工具产物未超期保留', () => {
    const victims = selectTtlVictims(
      [{ path: '.yuna/local/tool-results/thread-1/a.txt', mtimeMs: now - 3 * day }],
      now,
    );
    expect(victims).toHaveLength(0);
  });

  it('临时目录超过 3 天被判定清理', () => {
    const victims = selectTtlVictims([{ path: '.yuna/tmp/a.ps1', mtimeMs: now - 4 * day }], now);
    expect(victims).toHaveLength(1);
  });

  it('临时目录未超期保留', () => {
    const victims = selectTtlVictims([{ path: '.yuna/tmp/a.ps1', mtimeMs: now - 1 * day }], now);
    expect(victims).toHaveLength(0);
  });

  it('记忆目录永远豁免', () => {
    const victims = selectTtlVictims(
      [{ path: '.yuna/memory/决策记录.md', mtimeMs: now - 400 * day }],
      now,
    );
    expect(victims).toHaveLength(0);
  });

  it('未来修改时间的文件不清理', () => {
    const victims = selectTtlVictims(
      [{ path: '.yuna/tmp/a.ps1', mtimeMs: now + day }],
      now,
    );
    expect(victims).toHaveLength(0);
  });

  it('常量与设计一致（工具产物 7 天 / 临时 3 天）', () => {
    expect(TOOL_RESULT_TTL_DAYS).toBe(7);
    expect(TMP_TTL_DAYS).toBe(3);
    expect(EXEMPT_DIRS).toContain('.yuna/memory');
  });

  it('未知目录不做清理', () => {
    const victims = selectTtlVictims([{ path: 'docs/readme.md', mtimeMs: now - 400 * day }], now);
    expect(victims).toHaveLength(0);
  });
});
