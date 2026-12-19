/**
 * 稳定前缀冻结器：身份一致跳过重算、漂移按指纹比对、变化替换冻结、容量 LRU 淘汰
 *
 * 行为等价口径：身份一致时复用产物必须与现算产物逐字节一致
 * （同输入下 bytes / fingerprint / byteLength 全等，见「行为等价」用例）。
 */
import {
  computeStablePrefix,
  readToolDescription,
  readToolName,
  type StablePrefix,
} from '../stablePrefix';
import {
  createStablePrefixFreezer,
  STABLE_PREFIX_FREEZER_MAX_ENTRIES,
  type StablePrefixIdentityInput,
} from '../stablePrefixFreezer';
import {
  createStablePrefixTurnReuser,
  type FrozenCompactionPrefix,
  type FrozenTurnPrefix,
  type StablePrefixTurnRebuildCallbacks,
  type StablePrefixTurnReuseRequest,
} from '../stablePrefixTurnReuse';

/** 工具入参 schema（对象） */
const SCHEMA_OBJECT = {
  type: 'object',
  properties: { path: { type: 'string' } },
  required: ['path'],
};

/** 同一 schema 内容的另一种键序（新对象引用） */
const SCHEMA_OBJECT_REORDERED = {
  required: ['path'],
  properties: { path: { type: 'string' } },
  type: 'object',
};

/** 构造工具定义 */
function makeTool(
  name: string,
  description: string,
  schema: unknown = SCHEMA_OBJECT,
): Record<string, unknown> {
  return { name, description, inputSchema: schema };
}

/** 构造冻结身份输入（与现算入参同口径） */
function makeInput(system: string, tools: unknown[]): StablePrefixIdentityInput {
  return { system, tools };
}

/** 现算冻结产物（与冻结器 build 闭包同口径口径） */
function compute(input: StablePrefixIdentityInput, toolsRevision = 'r1'): StablePrefix {
  return computeStablePrefix({ system: input.system, tools: [...input.tools], toolsRevision });
}

describe('稳定前缀冻结器 · 身份复用', () => {
  it('首建返回新算产物并标注 first-build', () => {
    const freezer = createStablePrefixFreezer();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const first = freezer.get('t|m', input, () => compute(input));

    expect(first.reused).toBe(false);
    expect(first.reason).toBe('first-build');
    expect(first.prefix.fingerprint).toBe(compute(input).fingerprint);
  });

  it('身份一致时跳过构建并返回同一冻结对象', () => {
    const freezer = createStablePrefixFreezer();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    let builds = 0;
    const build = () => {
      builds += 1;
      return compute(input);
    };
    const first = freezer.get('t|m', input, build);
    const second = freezer.get('t|m', input, build);

    expect(builds).toBe(1);
    expect(second.reused).toBe(true);
    expect(second.reason).toBe('identity-hit');
    expect(second.prefix).toBe(first.prefix);
  });

  it('行为等价：身份一致时复用产物与现算产物逐字节一致', () => {
    const freezer = createStablePrefixFreezer();
    const input = makeInput('系统提示', [
      makeTool('read_file', '读取文件'),
      makeTool('write_file', '写入文件'),
    ]);
    freezer.get('t|m', input, () => compute(input));
    const hit = freezer.get('t|m', input, () => compute(input));
    const fresh = compute(input);

    expect(hit.prefix.bytes).toBe(fresh.bytes);
    expect(hit.prefix.byteLength).toBe(fresh.byteLength);
    expect(hit.prefix.fingerprint).toBe(fresh.fingerprint);
  });

  it('多 scope 相互隔离', () => {
    const freezer = createStablePrefixFreezer();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    let builds = 0;
    const build = () => {
      builds += 1;
      return compute(input);
    };
    const a = freezer.get('t1|m', input, build);
    const b = freezer.get('t2|m', input, build);

    expect(builds).toBe(2);
    expect(b.prefix.fingerprint).toBe(a.prefix.fingerprint);
    expect(b.prefix).not.toBe(a.prefix);
  });
});

describe('稳定前缀冻结器 · 身份漂移', () => {
  it('schema 引用更换但内容一致时重建并按指纹对齐复用旧产物', () => {
    const freezer = createStablePrefixFreezer();
    const first = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件')]),
      (input) => compute(input),
    );
    // 新 schema 对象（键序重排）→ 身份漂移 → 重建 → 指纹一致 → 复用旧冻结产物
    const aligned = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件', SCHEMA_OBJECT_REORDERED)]),
      (input) => compute(input),
    );

    expect(aligned.reused).toBe(false);
    expect(aligned.reason).toBe('drift-align');
    expect(aligned.prefix).toBe(first.prefix);
  });

  it('对齐后新身份后续轮命中', () => {
    const freezer = createStablePrefixFreezer();
    const driftedInput = makeInput(
      '系统提示',
      [makeTool('read_file', '读取文件', SCHEMA_OBJECT_REORDERED)],
    );
    freezer.get('t|m', makeInput('系统提示', [makeTool('read_file', '读取文件')]), (input) =>
      compute(input),
    );
    freezer.get('t|m', driftedInput, (input) => compute(input));
    let builds = 0;
    const hit = freezer.get('t|m', driftedInput, () => {
      builds += 1;
      return compute(driftedInput);
    });

    expect(builds).toBe(0);
    expect(hit.reused).toBe(true);
    expect(hit.reason).toBe('identity-hit');
  });

  it('system 变化时指纹变化并替换冻结', () => {
    const freezer = createStablePrefixFreezer();
    const first = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件')]),
      (input) => compute(input),
    );
    const next = freezer.get(
      't|m',
      makeInput('系统提示二', [makeTool('read_file', '读取文件')]),
      (input) => compute(input),
    );

    expect(next.reused).toBe(false);
    expect(next.reason).toBe('drift-replace');
    expect(next.prefix.fingerprint).not.toBe(first.prefix.fingerprint);
    expect(next.prefix.bytes).toBe(compute(makeInput('系统提示二', [makeTool('read_file', '读取文件')])).bytes);
  });

  it('工具名变化时指纹变化并替换冻结', () => {
    const freezer = createStablePrefixFreezer();
    const first = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件')]),
      (input) => compute(input),
    );
    const next = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('write_file', '写入文件')]),
      (input) => compute(input),
    );

    expect(next.reason).toBe('drift-replace');
    expect(next.prefix.fingerprint).not.toBe(first.prefix.fingerprint);
  });

  it('工具描述变化时指纹变化并替换冻结', () => {
    const freezer = createStablePrefixFreezer();
    const first = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件')]),
      (input) => compute(input),
    );
    const next = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件二')]),
      (input) => compute(input),
    );

    expect(next.reason).toBe('drift-replace');
    expect(next.prefix.fingerprint).not.toBe(first.prefix.fingerprint);
  });

  it('工具数量变化时指纹变化并替换冻结', () => {
    const freezer = createStablePrefixFreezer();
    const first = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件')]),
      (input) => compute(input),
    );
    const next = freezer.get(
      't|m',
      makeInput('系统提示', [makeTool('read_file', '读取文件'), makeTool('glob', '列举文件')]),
      (input) => compute(input),
    );

    expect(next.reason).toBe('drift-replace');
    expect(next.prefix.fingerprint).not.toBe(first.prefix.fingerprint);
  });
});

describe('稳定前缀冻结器 · 容量上限', () => {
  it('超出容量上限按 LRU 淘汰最旧 scope', () => {
    const freezer = createStablePrefixFreezer({ maxEntries: 2 });
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    let builds = 0;
    const build = () => {
      builds += 1;
      return compute(input);
    };
    freezer.get('t1|m', input, build);
    freezer.get('t2|m', input, build);
    freezer.get('t3|m', input, build);

    expect(builds).toBe(3);
    // t1 已被淘汰：再次读取触发重建
    const again = freezer.get('t1|m', input, build);

    expect(builds).toBe(4);
    expect(again.reason).toBe('first-build');
  });

  it('命中刷新 LRU 次序避免误淘汰', () => {
    const freezer = createStablePrefixFreezer({ maxEntries: 2 });
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    let builds = 0;
    const build = () => {
      builds += 1;
      return compute(input);
    };
    freezer.get('t1|m', input, build);
    freezer.get('t2|m', input, build);
    // 刷新 t1 次序后，淘汰对象变为 t2
    freezer.get('t1|m', input, build);
    freezer.get('t3|m', input, build);
    freezer.get('t1|m', input, build);

    expect(builds).toBe(3);
  });

  it('默认容量上限为正数常量', () => {
    expect(STABLE_PREFIX_FREEZER_MAX_ENTRIES).toBeGreaterThanOrEqual(1);
  });
});

// ─── 轮次复用器：压缩前缀产物随冻结条目驻留复用 ───

/** 现算压缩前缀产物（与生产 renderCompactionSystemText/toAnthropicCompactionTools 同构的纯函数） */
function buildCompactionArtifacts(input: StablePrefixIdentityInput): FrozenCompactionPrefix {
  return {
    ...(input.system ? { system: `文本:${input.system}` } : {}),
    tools: input.tools.map((tool) => ({
      name: readToolName(tool),
      description: readToolDescription(tool),
    })),
  };
}

/** 组装轮次复用请求 */
function makeRequest(
  system: string,
  tools: readonly unknown[],
  scope = 't|m',
): StablePrefixTurnReuseRequest {
  return { scope, system, tools };
}

/** 组装构建回调集合（buildCompaction 可计数） */
function makeCallbacks(
  input: StablePrefixIdentityInput,
  counter?: { builds: number },
): StablePrefixTurnRebuildCallbacks {
  return {
    buildPrefix: (identityInput) => compute(identityInput),
    buildCompaction: () => {
      if (counter) {
        counter.builds += 1;
      }
      return buildCompactionArtifacts(input);
    },
  };
}

describe('稳定前缀轮次复用器 · 压缩产物冻结', () => {
  it('首建现算压缩产物并驻留（标注 slot-miss）', () => {
    const reuser = createStablePrefixTurnReuser();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const counter = { builds: 0 };
    const first = reuser.get(makeRequest(input.system, input.tools), makeCallbacks(input, counter));

    expect(counter.builds).toBe(1);
    expect(first.compactionReused).toBe(false);
    expect(first.compactionReason).toBe('slot-miss');
    expect(first.compaction).toEqual(buildCompactionArtifacts(input));
  });

  it('身份一致轮复用压缩产物且现算回调不执行', () => {
    const reuser = createStablePrefixTurnReuser();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const counter = { builds: 0 };
    reuser.get(makeRequest(input.system, input.tools), makeCallbacks(input, counter));
    // 每轮新对象引用（模拟工具集逐轮重建），内容一致
    const nextInput = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const second = reuser.get(
      makeRequest(nextInput.system, nextInput.tools),
      makeCallbacks(nextInput, counter),
    );

    expect(counter.builds).toBe(1);
    expect(second.compactionReused).toBe(true);
    expect(second.compactionReason).toBe('hit');
    expect(second.reused).toBe(true);
    expect(second.reason).toBe('identity-hit');
  });

  it('行为等价：复用产物与现算产物逐字节一致', () => {
    const reuser = createStablePrefixTurnReuser();
    const input = makeInput('系统提示', [
      makeTool('read_file', '读取文件'),
      makeTool('write_file', '写入文件'),
    ]);
    reuser.get(makeRequest(input.system, input.tools), makeCallbacks(input));
    const nextInput = makeInput('系统提示', [
      makeTool('read_file', '读取文件'),
      makeTool('write_file', '写入文件'),
    ]);
    const reused = reuser.get(
      makeRequest(nextInput.system, nextInput.tools),
      makeCallbacks(nextInput),
    );
    const fresh = buildCompactionArtifacts(nextInput);

    expect(JSON.stringify(reused.compaction)).toBe(JSON.stringify(fresh));
    expect(reused.compaction.tools).not.toBe(fresh.tools);
  });

  it('身份漂移但指纹一致且工具序不变时复用压缩产物', () => {
    const reuser = createStablePrefixTurnReuser();
    const first = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const counter = { builds: 0 };
    reuser.get(makeRequest(first.system, first.tools), makeCallbacks(first, counter));
    // schema 键序重排（新引用同内容）→ 身份漂移 → 指纹一致 → 压缩产物复用
    const drifted = makeInput('系统提示', [
      makeTool('read_file', '读取文件', SCHEMA_OBJECT_REORDERED),
    ]);
    const aligned = reuser.get(
      makeRequest(drifted.system, drifted.tools),
      makeCallbacks(drifted, counter),
    );

    expect(counter.builds).toBe(1);
    expect(aligned.reason).toBe('drift-align');
    expect(aligned.compactionReused).toBe(true);
    expect(aligned.compactionReason).toBe('hit');
  });

  it('指纹变化时现算并替换驻留产物（标注 prefix-miss）', () => {
    const reuser = createStablePrefixTurnReuser();
    const first = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    reuser.get(makeRequest(first.system, first.tools), makeCallbacks(first));
    const changed = makeInput('系统提示二', [makeTool('read_file', '读取文件')]);
    const counter = { builds: 0 };
    const next = reuser.get(
      makeRequest(changed.system, changed.tools),
      makeCallbacks(changed, counter),
    );
    const fresh = buildCompactionArtifacts(changed);

    expect(counter.builds).toBe(1);
    expect(next.reason).toBe('drift-replace');
    expect(next.compactionReused).toBe(false);
    expect(next.compactionReason).toBe('prefix-miss');
    expect(JSON.stringify(next.compaction)).toBe(JSON.stringify(fresh));
  });

  it('同名集工具序变化时不复用（order-drift）且产物按新序现算', () => {
    const reuser = createStablePrefixTurnReuser();
    const first = makeInput('系统提示', [
      makeTool('read_file', '读取文件'),
      makeTool('write_file', '写入文件'),
    ]);
    reuser.get(makeRequest(first.system, first.tools), makeCallbacks(first));
    // 同名集反序（内容一致）→ 指纹不变但线上工具序漂移 → 产物必须按新序现算
    const reordered = makeInput('系统提示', [
      makeTool('write_file', '写入文件'),
      makeTool('read_file', '读取文件'),
    ]);
    const counter = { builds: 0 };
    const next = reuser.get(
      makeRequest(reordered.system, reordered.tools),
      makeCallbacks(reordered, counter),
    );
    const fresh = buildCompactionArtifacts(reordered);

    expect(counter.builds).toBe(1);
    expect(next.compactionReused).toBe(false);
    expect(next.compactionReason).toBe('order-drift');
    expect(JSON.stringify(next.compaction)).toBe(JSON.stringify(fresh));
  });

  it('scope 淘汰后压缩产物重建（容量沿用冻结器上限）', () => {
    const reuser = createStablePrefixTurnReuser({ maxEntries: 1 });
    const a = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    reuser.get(makeRequest(a.system, a.tools, 't1|m'), makeCallbacks(a));
    const b = makeInput('系统提示', [makeTool('write_file', '写入文件')]);
    reuser.get(makeRequest(b.system, b.tools, 't2|m'), makeCallbacks(b));
    const counter = { builds: 0 };
    const again = reuser.get(
      makeRequest(a.system, a.tools, 't1|m'),
      makeCallbacks(a, counter),
    );

    expect(counter.builds).toBe(1);
    expect(again.compactionReused).toBe(false);
    expect(again.compactionReason).toBe('slot-miss');
  });
});

// ─── 轮次复用器 · 轮次全量前缀产物驻留（升格层） ───

/** 现算轮次全量前缀产物（与生产 cacheSystemText/wireTools 同构的纯函数） */
function buildTurnArtifacts(input: StablePrefixIdentityInput): FrozenTurnPrefix {
  return {
    systemText: `线上:${input.system}`,
    tools: input.tools.map((tool) => ({ wire: readToolName(tool) })),
  };
}

describe('稳定前缀轮次复用器 · 轮次全量前缀产物冻结', () => {
  /** 组装带 buildTurn 的构建回调集合（buildTurn 可计数） */
  function makeTurnCallbacks(
    input: StablePrefixIdentityInput,
    counter?: { builds: number },
  ): StablePrefixTurnRebuildCallbacks {
    return {
      ...makeCallbacks(input),
      buildTurn: () => {
        if (counter) {
          counter.builds += 1;
        }
        return buildTurnArtifacts(input);
      },
    };
  }

  it('首建现算轮次产物并驻留（标注 slot-miss）', () => {
    const reuser = createStablePrefixTurnReuser();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const counter = { builds: 0 };
    const first = reuser.get(makeRequest(input.system, input.tools), makeTurnCallbacks(input, counter));

    expect(counter.builds).toBe(1);
    expect(first.turnReused).toBe(false);
    expect(first.turnReason).toBe('slot-miss');
    expect(first.turn).toEqual(buildTurnArtifacts(input));
  });

  it('指纹未变轮次复用轮次产物（零重渲染）', () => {
    const reuser = createStablePrefixTurnReuser();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const counter = { builds: 0 };
    const first = reuser.get(makeRequest(input.system, input.tools), makeTurnCallbacks(input, counter));
    const nextInput = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const second = reuser.get(
      makeRequest(nextInput.system, nextInput.tools),
      makeTurnCallbacks(nextInput, counter),
    );

    expect(counter.builds).toBe(1);
    expect(second.turnReused).toBe(true);
    expect(second.turnReason).toBe('hit');
    expect(second.turn).toBe(first.turn);
  });

  it('指纹变化时轮次产物按新内容现算并替换驻留', () => {
    const reuser = createStablePrefixTurnReuser();
    const first = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    reuser.get(makeRequest(first.system, first.tools), makeTurnCallbacks(first));
    const changed = makeInput('系统提示二', [makeTool('read_file', '读取文件')]);
    const counter = { builds: 0 };
    const next = reuser.get(
      makeRequest(changed.system, changed.tools),
      makeTurnCallbacks(changed, counter),
    );

    expect(counter.builds).toBe(1);
    expect(next.turnReused).toBe(false);
    expect(next.turnReason).toBe('prefix-miss');
    expect(next.turn).toEqual(buildTurnArtifacts(changed));
  });

  it('未提供 buildTurn 时轮次产物层直通不驻留', () => {
    const reuser = createStablePrefixTurnReuser();
    const input = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    reuser.get(makeRequest(input.system, input.tools), makeCallbacks(input));
    const nextInput = makeInput('系统提示', [makeTool('read_file', '读取文件')]);
    const second = reuser.get(makeRequest(nextInput.system, nextInput.tools), makeCallbacks(nextInput));

    expect(second.turnReused).toBe(false);
    expect(second.turnReason).toBe('slot-miss');
    expect(second.turn.tools).toEqual([...nextInput.tools]);
  });
});
