// check-gate 执行流测试：首次执行、跳过、失败清理、dry-run、强制与写入漂移
import { GATE_RECORD_VERSION, type GateEffects, type GateRecord } from '../lib/check-gate-core';
import { runCheckGate } from '../lib/check-gate-run';

/** 构造合法记录的测试夹具 */
function makeRecord(overrides: Partial<GateRecord> = {}): GateRecord {
  return {
    version: GATE_RECORD_VERSION,
    head: 'abc1234',
    files: { 'src/a.ts': 'sha-a', 'src/b.ts': 'sha-b' },
    recordedAt: '2026-10-29T00:00:00.000Z',
    ...overrides,
  };
}

/** 构造可变的假 effects，断言调用与副作用 */
function makeEffects(overrides: Partial<GateEffects> = {}): GateEffects & {
  written: string[];
  logs: string[];
} {
  const state = { written: [] as string[], logs: [] as string[] };
  return {
    written: state.written,
    logs: state.logs,
    readRecord: () => null,
    writeRecord: (raw: string) => state.written.push(raw),
    getHead: () => 'head-now',
    listDiffPaths: () => [],
    listUntrackedPaths: () => [],
    hashFile: () => 'sha-x',
    runChecks: () => 0,
    now: () => '2026-10-29T01:00:00.000Z',
    log: (message: string) => state.logs.push(message),
    ...overrides,
  };
}

describe('check-gate-run 执行流', () => {
  it('首次执行：跑检查并通过后写入记录', () => {
    const effects = makeEffects();
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(1);
    const saved = JSON.parse(effects.written[0]) as GateRecord;
    expect(saved.head).toBe('head-now');
    expect(saved.version).toBe(GATE_RECORD_VERSION);
  });

  it('指纹一致：跳过且不执行检查', () => {
    const files = { 'src/a.ts': 'sha-1' };
    const effects = makeEffects({
      readRecord: () => JSON.stringify(makeRecord({ files })),
      listDiffPaths: () => ['src/a.ts'],
      hashFile: () => 'sha-1',
      runChecks: () => {
        throw new Error('不应执行检查');
      },
    });
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(0);
    expect(effects.logs.join('\n')).toContain('跳过');
  });

  it('指纹不一致：重跑检查并覆盖记录', () => {
    const effects = makeEffects({
      readRecord: () => JSON.stringify(makeRecord({ files: { 'src/a.ts': 'sha-old' } })),
      listDiffPaths: () => ['src/a.ts'],
      hashFile: () => 'sha-new',
    });
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(1);
    const saved = JSON.parse(effects.written[0]) as GateRecord;
    expect(saved.files['src/a.ts']).toBe('sha-new');
  });

  it('检查失败：返回失败码且不写记录', () => {
    const effects = makeEffects({ runChecks: () => 1 });
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(1);
    expect(effects.written).toHaveLength(0);
  });

  it('dry-run：不跑检查不写记录', () => {
    const effects = makeEffects({
      runChecks: () => {
        throw new Error('不应执行检查');
      },
    });
    const code = runCheckGate({ force: false, dryRun: true, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(0);
  });

  it('强制模式：一致指纹仍执行检查', () => {
    const files = { 'src/a.ts': 'sha-1' };
    let ran = 0;
    const effects = makeEffects({
      readRecord: () => JSON.stringify(makeRecord({ files })),
      listDiffPaths: () => ['src/a.ts'],
      hashFile: () => 'sha-1',
      runChecks: () => {
        ran += 1;
        return 0;
      },
    });
    const code = runCheckGate({ force: true, dryRun: false, effects });
    expect(code).toBe(0);
    expect(ran).toBe(1);
  });

  it('指纹计算异常：保守执行且成功后不写残缺记录', () => {
    const effects = makeEffects({
      readRecord: () => JSON.stringify(makeRecord()),
      listDiffPaths: () => {
        throw new Error('git 失败');
      },
    });
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(0);
  });

  it('检查通过但新指纹不可得时保留旧记录', () => {
    const oldRecord = JSON.stringify(makeRecord());
    const effects = makeEffects({
      readRecord: () => oldRecord,
      listDiffPaths: (baseline) => {
        if (baseline === 'head-now') throw new Error('新基线不可用');
        return ['src/a.ts'];
      },
      hashFile: () => 'sha-1',
    });
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(0);
  });

  it('检查期间工作区漂移：通过但不写记录（防 TOCTOU）', () => {
    let ran = false;
    const effects = makeEffects({
      listDiffPaths: () => ['src/a.ts'],
      runChecks: () => {
        ran = true;
        return 0;
      },
      // 检查前快照为 sha-before，检查后复核变为 sha-after → 判定漂移
      hashFile: () => (ran ? 'sha-after' : 'sha-before'),
    });
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(0);
    expect(effects.logs.join('\n')).toContain('漂移');
  });

  it('检查期间工作区稳定：写入检查前快照内容', () => {
    const effects = makeEffects({
      listDiffPaths: () => ['src/a.ts'],
      hashFile: () => 'sha-stable',
    });
    const code = runCheckGate({ force: false, dryRun: false, effects });
    expect(code).toBe(0);
    expect(effects.written).toHaveLength(1);
    const saved = JSON.parse(effects.written[0]) as GateRecord;
    expect(saved.files['src/a.ts']).toBe('sha-stable');
  });
});
