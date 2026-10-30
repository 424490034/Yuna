// check-gate 指纹跳过层核心逻辑测试：记录解析、参数解析、指纹对比与跳过判定
import {
  computeFingerprint,
  decideGate,
  diffFingerprints,
  parseGateArgs,
  parseGateRecord,
  parseGitPathOutput,
  serializeRecord,
  GATE_RECORD_VERSION,
  MISSING_FILE_MARKER,
  type GateEffects,
  type GateRecord,
} from '../lib/check-gate-core';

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

describe('check-gate-core', () => {
  describe('parseGateRecord 记录解析', () => {
    it('合法 JSON 解析为记录', () => {
      const record = parseGateRecord(JSON.stringify(makeRecord()));
      expect(record).not.toBeNull();
      expect(record?.head).toBe('abc1234');
      expect(record?.files['src/a.ts']).toBe('sha-a');
    });

    it('空输入与非法 JSON 返回 null', () => {
      expect(parseGateRecord(null)).toBeNull();
      expect(parseGateRecord('')).toBeNull();
      expect(parseGateRecord('{ not json')).toBeNull();
    });

    it('版本不匹配或字段缺失返回 null', () => {
      expect(parseGateRecord(JSON.stringify(makeRecord({ version: 999 })))).toBeNull();
      expect(parseGateRecord(JSON.stringify({ version: GATE_RECORD_VERSION }))).toBeNull();
      expect(
        parseGateRecord(
          JSON.stringify(makeRecord({ files: 'not-an-object' as unknown as Record<string, string> })),
        ),
      ).toBeNull();
    });

    it('head 非十六进制形态返回 null（防 git 选项注入）', () => {
      expect(parseGateRecord(JSON.stringify(makeRecord({ head: '--cached' })))).toBeNull();
      expect(parseGateRecord(JSON.stringify(makeRecord({ head: 'abc123' })))).toBeNull();
      expect(parseGateRecord(JSON.stringify(makeRecord({ head: 'zzzzzzzz' })))).toBeNull();
    });
  });

  describe('parseGateArgs 命令行解析', () => {
    it('解析 --force 与 --dry-run', () => {
      expect(parseGateArgs([])).toEqual({ force: false, dryRun: false });
      expect(parseGateArgs(['--force'])).toEqual({ force: true, dryRun: false });
      expect(parseGateArgs(['--dry-run'])).toEqual({ force: false, dryRun: true });
      expect(parseGateArgs(['--force', '--dry-run'])).toEqual({ force: true, dryRun: true });
    });

    it('未知参数抛错（打错参数不静默执行）', () => {
      expect(() => parseGateArgs(['--dryrun'])).toThrow('未知参数');
      expect(() => parseGateArgs(['--frorce'])).toThrow('未知参数');
    });
  });

  describe('parseGitPathOutput 路径解析', () => {
    it('按 NUL 切分且非 ASCII 路径原样保留', () => {
      expect(parseGitPathOutput('src/功能文档.md\0src/a.ts\0')).toEqual(['src/功能文档.md', 'src/a.ts']);
    });

    it('空输出与末尾分隔符返回空或纯路径', () => {
      expect(parseGitPathOutput('')).toEqual([]);
      expect(parseGitPathOutput('a.ts\0')).toEqual(['a.ts']);
    });
  });

  describe('diffFingerprints 指纹对比', () => {
    it('完全一致返回空数组', () => {
      const files = { 'src/a.ts': 'sha-1' };
      expect(diffFingerprints(files, { ...files })).toEqual([]);
    });

    it('内容变化、新增、消失分别报告', () => {
      const diffs = diffFingerprints(
        { 'src/a.ts': 'sha-1', 'src/b.ts': 'sha-2' },
        { 'src/a.ts': 'sha-9', 'src/c.ts': 'sha-3' },
      );
      expect(diffs).toHaveLength(3);
      expect(diffs.some((item) => item.includes('src/a.ts') && item.includes('变更'))).toBe(true);
      expect(diffs.some((item) => item.includes('src/c.ts') && item.includes('新增'))).toBe(true);
      expect(diffs.some((item) => item.includes('src/b.ts') && item.includes('消失'))).toBe(true);
    });
  });

  describe('computeFingerprint 指纹构建', () => {
    it('合并变更集与未跟踪文件并按路径排序', () => {
      const effects = makeEffects({
        listDiffPaths: () => ['src/z.ts', 'src/a.ts'],
        listUntrackedPaths: () => ['src/m.ts'],
        hashFile: (path) => `sha-of-${path}`,
      });
      const files = computeFingerprint(effects, 'baseline');
      expect(Object.keys(files)).toEqual(['src/a.ts', 'src/m.ts', 'src/z.ts']);
      expect(files['src/a.ts']).toBe('sha-of-src/a.ts');
    });

    it('磁盘缺失的变更文件记为删除标记', () => {
      const effects = makeEffects({
        listDiffPaths: () => ['src/gone.ts'],
        listUntrackedPaths: () => [],
        hashFile: () => null,
      });
      expect(computeFingerprint(effects, 'baseline')['src/gone.ts']).toBe(MISSING_FILE_MARKER);
    });

    it('中文路径可正常哈希（非 ASCII 不落入删除标记）', () => {
      const effects = makeEffects({
        listDiffPaths: () => ['src/功能文档.md'],
        listUntrackedPaths: () => [],
        hashFile: (path) => (path === 'src/功能文档.md' ? 'sha-cn' : null),
      });
      expect(computeFingerprint(effects, 'baseline')['src/功能文档.md']).toBe('sha-cn');
    });
  });

  describe('decideGate 跳过判定', () => {
    it('无记录时执行检查', () => {
      const decision = decideGate({ record: null, current: {}, force: false });
      expect(decision.action).toBe('run');
      expect(decision.reason).toContain('无');
    });

    it('指纹一致时跳过', () => {
      const files = { 'src/a.ts': 'sha-1' };
      const decision = decideGate({ record: makeRecord({ files }), current: { ...files }, force: false });
      expect(decision.action).toBe('skip');
    });

    it('指纹不一致时执行检查并给出差异摘要', () => {
      const decision = decideGate({
        record: makeRecord({ files: { 'src/a.ts': 'sha-1' } }),
        current: { 'src/a.ts': 'sha-2' },
        force: false,
      });
      expect(decision.action).toBe('run');
      expect(decision.reason).toContain('src/a.ts');
    });

    it('强制模式忽略一致指纹', () => {
      const files = { 'src/a.ts': 'sha-1' };
      const decision = decideGate({ record: makeRecord({ files }), current: { ...files }, force: true });
      expect(decision.action).toBe('run');
    });

    it('指纹计算失败时保守执行', () => {
      const decision = decideGate({ record: makeRecord(), current: null, force: false });
      expect(decision.action).toBe('run');
      expect(decision.reason).toContain('保守');
    });
  });

  describe('serializeRecord 记录序列化', () => {
    it('序列化后可被 parseGateRecord 还原', () => {
      const record = makeRecord();
      const restored = parseGateRecord(serializeRecord(record));
      expect(restored).toEqual(record);
    });
  });
});
