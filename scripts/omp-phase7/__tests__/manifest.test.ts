import {
  PHASE6_WORKFLOW_IDS,
  PHASE7_DOMAINS,
  PHASE7_RESIDUALS,
  PHASE7_UNITS,
  PHASE7_WORKFLOW_IDS,
  REMAINING_UNIT_IDS,
  validateManifest,
} from '../manifest';

/** 允许的单元状态。 */
const ALLOWED_STATUS = new Set(['implemented', 'adapted', 'partial', 'planned', 'excluded']);

/** 计算 ID 重复项。 */
function findDuplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      duplicates.add(id);
    }
    seen.add(id);
  }
  return [...duplicates];
}

describe('phase7 manifest', () => {
  it('包含 61 项基线清单和 25/27/9 分组', () => {
    expect(PHASE7_UNITS).toHaveLength(61);
    expect(REMAINING_UNIT_IDS).toHaveLength(25);
    expect(PHASE6_WORKFLOW_IDS).toHaveLength(27);
    expect(PHASE7_WORKFLOW_IDS).toHaveLength(9);
  });

  it('所有单元 ID 唯一', () => {
    const ids = PHASE7_UNITS.map((unit) => unit.id);
    expect(findDuplicates(ids)).toEqual([]);
  });

  it('域权重合计为 100 且所有单元域有效', () => {
    const totalWeight = PHASE7_DOMAINS.reduce((sum, domain) => sum + domain.weight, 0);
    expect(totalWeight).toBe(100);
    const domainIds = new Set(PHASE7_DOMAINS.map((domain) => domain.id));
    for (const unit of PHASE7_UNITS) {
      expect(domainIds.has(unit.domain)).toBe(true);
    }
  });

  it('25 个剩余单元与 39 号清单一致', () => {
    expect(new Set(REMAINING_UNIT_IDS)).toEqual(
      new Set([
        'auto-graph',
        'autoresearch',
        'cli',
        'downloads',
        'eval',
        'ida',
        'job-widgets',
        'launch',
        'live',
        'markit',
        'ovnfs',
        'predict',
        'spotlight',
        'stencil',
        'stream',
        'subprocess',
        'tiny',
        'vibe',
        'cli.ts',
        'cli-commands.ts',
        'main.ts',
        'index.ts',
        'startup-splash.ts',
        'cursor.ts',
        'cursor-bridge-tools.ts',
      ]),
    );
  });

  it('六期工作流为 27 项、七期工作流为 9 项', () => {
    expect(new Set(PHASE6_WORKFLOW_IDS)).toEqual(
      new Set([
        'WS-S',
        'WS-W',
        'WS-C',
        'WS-D',
        'WS-T',
        'WS-U',
        'WS-V',
        'WS-BR',
        'WS-X',
        'WS-E',
        'WS-L',
        'WS-M',
        'WS-P',
        'WS-G',
        'WS-H',
        'WS-Q',
        'WS-R',
        'WS-AG',
        'WS-CM',
        'WS-AP',
        'WS-CL',
        'WS-MD',
        'WS-ST',
        'WS-GL',
        'WS-DG',
        'WS-CU',
        'WS-PL',
      ]),
    );
    expect(new Set(PHASE7_WORKFLOW_IDS)).toEqual(
      new Set(['WS-71', 'WS-72', 'WS-73', 'WS-74', 'WS-75', 'WS-76', 'WS-77', 'WS-78', 'WS-79']),
    );
  });

  it('残余 ID 唯一且覆盖 23 项', () => {
    const ids = PHASE7_RESIDUALS.map((item) => item.id);
    expect(ids).toHaveLength(23);
    expect(findDuplicates(ids)).toEqual([]);
    for (const item of PHASE7_RESIDUALS) {
      expect(item.owner.length).toBeGreaterThan(0);
      expect(item.closeCondition.length).toBeGreaterThan(0);
    }
  });

  it('每个单元有完整字段和合法状态', () => {
    for (const unit of PHASE7_UNITS) {
      expect(unit.id.trim().length).toBeGreaterThan(0);
      expect(unit.title.trim().length).toBeGreaterThan(0);
      expect(unit.domain.trim().length).toBeGreaterThan(0);
      expect(ALLOWED_STATUS.has(unit.status)).toBe(true);
      expect(Array.isArray(unit.localCandidates)).toBe(true);
      expect(Array.isArray(unit.evidencePaths)).toBe(true);
    }
  });

  it('剩余单元都有上游路径，阶段归属正确', () => {
    for (const unit of PHASE7_UNITS.filter((item) => item.kind === 'remaining')) {
      expect(unit.upstreamPath).toBeTruthy();
      expect(REMAINING_UNIT_IDS).toContain(unit.id.replace('remaining:', ''));
    }
    for (const unit of PHASE7_UNITS.filter((item) => item.kind === 'phase6-workflow')) {
      expect(unit.status).toBe('implemented');
      expect(unit.evidencePaths.length).toBeGreaterThan(0);
    }
    for (const unit of PHASE7_UNITS.filter((item) => item.kind === 'phase7-workflow')) {
      expect(['planned', 'partial']).toContain(unit.status);
    }
  });

  it('WS-72/73/77 首切片标记为 partial', () => {
    for (const id of ['phase7:WS-72', 'phase7:WS-73', 'phase7:WS-77']) {
      const unit = PHASE7_UNITS.find((item) => item.id === id);
      expect(unit?.status).toBe('partial');
      expect(unit?.localCandidates.length).toBeGreaterThan(0);
      expect(unit?.evidencePaths.length).toBeGreaterThan(0);
    }
  });

  it('WS-71/WS-76 暂缓并引用残余', () => {
    const ws71 = PHASE7_UNITS.find((unit) => unit.id === 'phase7:WS-71');
    const ws76 = PHASE7_UNITS.find((unit) => unit.id === 'phase7:WS-76');
    expect(ws71?.residualId).toBe('R-WS71-01');
    expect(ws71?.note).toContain('暂缓');
    expect(ws76?.residualId).toBe('R-WS76-01');
    expect(ws76?.note).toContain('暂缓');
  });

  it('validateManifest 返回空错误列表', () => {
    expect(validateManifest()).toEqual([]);
  });
});
