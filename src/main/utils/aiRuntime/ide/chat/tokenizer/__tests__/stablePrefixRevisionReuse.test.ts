/**
 * 稳定前缀指纹复用测试：memo 命中 / 修订号失效 / 冻结器与轮次复用器身份准确
 */
import {
  computeStablePrefix,
  readStablePrefixMemoStats,
  resetStablePrefixMemo,
} from '../../contextEntries/stablePrefix';
import {
  createStablePrefixFreezer,
  type StablePrefixIdentityInput,
} from '../../contextEntries/stablePrefixFreezer';
import {
  createStablePrefixTurnReuser,
  type StablePrefixTurnRebuildCallbacks,
  type StablePrefixTurnReuseRequest,
} from '../../contextEntries/stablePrefixTurnReuse';

/** 工具 schema（同一引用，保证身份稳定） */
const SCHEMA = {
  type: 'object',
  properties: { path: { type: 'string' } },
  required: ['path'],
};

/** 构造工具定义 */
function makeTool(name: string, description: string, schema: unknown = SCHEMA): Record<string, unknown> {
  return { name, description, inputSchema: schema };
}

/** 按身份输入现算前缀（修订号取自入参） */
function compute(input: StablePrefixIdentityInput) {
  return computeStablePrefix({
    system: input.system,
    tools: [...input.tools],
    toolsRevision: input.toolsRevision ?? '',
  });
}

/** 组装轮次复用请求 */
function makeRequest(toolsRevision: string): StablePrefixTurnReuseRequest {
  return {
    scope: 'thread|model',
    system: '系统提示',
    tools: [makeTool('read_file', '读取文件')],
    toolsRevision,
  };
}

beforeEach(() => {
  resetStablePrefixMemo();
});

describe('前缀 memo · 复用与失效', () => {
  it('同身份重复计算命中 memo，产物与首次逐字节一致且不共享引用', () => {
    const tools = [makeTool('read_file', '读取文件')];
    const first = computeStablePrefix({ system: 'sys', tools, toolsRevision: 'r1' });
    const second = computeStablePrefix({ system: 'sys', tools, toolsRevision: 'r1' });

    expect(second).not.toBe(first);
    expect(second.bytes).toBe(first.bytes);
    expect(second.byteLength).toBe(first.byteLength);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(readStablePrefixMemoStats()).toEqual({ hit: 1, miss: 1 });
  });

  it('system 变化时指纹变化且走重算', () => {
    const tools = [makeTool('read_file', '读取文件')];
    const first = computeStablePrefix({ system: 'sys', tools, toolsRevision: 'r1' });
    const second = computeStablePrefix({ system: 'sys-2', tools, toolsRevision: 'r1' });

    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(readStablePrefixMemoStats()).toEqual({ hit: 0, miss: 2 });
  });

  it('工具集修订号变化时指纹变化且失效', () => {
    const tools = [makeTool('read_file', '读取文件')];
    const first = computeStablePrefix({ system: 'sys', tools, toolsRevision: 'r1' });
    const second = computeStablePrefix({ system: 'sys', tools, toolsRevision: 'r2' });

    expect(second.toolsRevision).toBe('r2');
    expect(second.fingerprint).not.toBe(first.fingerprint);
  });

  it('system 变化但 schema 引用未变时复用工具序列化，不重复规范化', () => {
    let heavyAccesses = 0;
    const schema = {
      type: 'object',
      get properties() {
        heavyAccesses += 1;
        return { path: { type: 'string' } };
      },
    };
    const first = computeStablePrefix({
      system: 'sys-1',
      tools: [{ name: 'read_file', description: '读取文件', inputSchema: schema }],
      toolsRevision: 'r1',
    });
    const afterFirst = heavyAccesses;
    expect(afterFirst).toBeGreaterThan(0);

    const second = computeStablePrefix({
      system: 'sys-2',
      tools: [{ name: 'read_file', description: '读取文件', inputSchema: schema }],
      toolsRevision: 'r1',
    });

    expect(heavyAccesses).toBe(afterFirst);
    expect(second.fingerprint).not.toBe(first.fingerprint);
  });

  it('工具描述或 schema 变化时指纹变化且失效', () => {
    const first = computeStablePrefix({
      system: 'sys',
      tools: [makeTool('read_file', '读取文件')],
      toolsRevision: 'r1',
    });
    const descriptionChanged = computeStablePrefix({
      system: 'sys',
      tools: [makeTool('read_file', '读取文件二')],
      toolsRevision: 'r1',
    });
    const schemaChanged = computeStablePrefix({
      system: 'sys',
      tools: [makeTool('read_file', '读取文件', { type: 'object', properties: {} })],
      toolsRevision: 'r1',
    });

    expect(descriptionChanged.fingerprint).not.toBe(first.fingerprint);
    expect(schemaChanged.fingerprint).not.toBe(first.fingerprint);
  });

  it('重置 memo 后结果与缓存结果一致', () => {
    const tools = [makeTool('read_file', '读取文件')];
    const cached = computeStablePrefix({ system: 'sys', tools, toolsRevision: 'r1' });
    resetStablePrefixMemo();
    const fresh = computeStablePrefix({ system: 'sys', tools, toolsRevision: 'r1' });

    expect(fresh.bytes).toBe(cached.bytes);
    expect(fresh.fingerprint).toBe(cached.fingerprint);
    expect(readStablePrefixMemoStats()).toEqual({ hit: 0, miss: 1 });
  });
});

describe('冻结器 · 修订号参与身份判定', () => {
  it('修订号不变命中复用，修订号变化触发重建', () => {
    const freezer = createStablePrefixFreezer();
    let builds = 0;
    const build = (input: StablePrefixIdentityInput) => {
      builds += 1;
      return compute(input);
    };
    const tools = [makeTool('read_file', '读取文件')];
    const first = freezer.get('s', { system: 'sys', tools, toolsRevision: 'r1' }, build);
    const second = freezer.get('s', { system: 'sys', tools, toolsRevision: 'r1' }, build);

    expect(second.reason).toBe('identity-hit');
    expect(builds).toBe(1);

    const third = freezer.get('s', { system: 'sys', tools, toolsRevision: 'r2' }, build);
    expect(builds).toBe(2);
    expect(third.reason).not.toBe('identity-hit');
    expect(third.prefix.toolsRevision).toBe('r2');
    expect(third.prefix.fingerprint).not.toBe(first.prefix.fingerprint);
  });
});

describe('轮次复用器 · 修订号使产物失效', () => {
  it('修订号变化时前缀与压缩产物一并重建', () => {
    const reuser = createStablePrefixTurnReuser();
    let compactionBuilds = 0;
    const callbacks: StablePrefixTurnRebuildCallbacks = {
      buildPrefix: (input) => compute(input),
      buildCompaction: () => {
        compactionBuilds += 1;
        return { system: 'compaction', tools: [] };
      },
    };

    const first = reuser.get(makeRequest('r1'), callbacks);
    expect(first.compactionReason).toBe('slot-miss');
    expect(first.prefix.toolsRevision).toBe('r1');

    const second = reuser.get(makeRequest('r1'), callbacks);
    expect(second.compactionReused).toBe(true);
    expect(compactionBuilds).toBe(1);

    const third = reuser.get(makeRequest('r2'), callbacks);
    expect(third.prefix.toolsRevision).toBe('r2');
    expect(third.compactionReused).toBe(false);
    expect(third.compactionReason).toBe('prefix-miss');
    expect(compactionBuilds).toBe(2);

    const fourth = reuser.get(makeRequest('r2'), callbacks);
    expect(fourth.compactionReused).toBe(true);
    expect(compactionBuilds).toBe(2);
  });
});
