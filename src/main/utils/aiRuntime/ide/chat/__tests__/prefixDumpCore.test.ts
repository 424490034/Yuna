/**
 * prefixDumpCore 单测：快照构建（保序/剥函数/hash）、开关门禁、容量轮转。
 */
import { mkdtemp, readdir, readFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  buildRequestSnapshot,
  buildToolSnapshot,
  dumpWireRequest,
  indexLogLine,
  isPrefixDumpEnabled,
  PREFIX_DUMP_KEEP_PER_THREAD,
  resolvePrefixDumpDir,
  rotateOldDumps,
  snapshotFileName,
  stableStringify,
  WIRE_DUMP_SUBDIR,
  writeRequestDump,
} from '../prefixDumpCore';

describe('stableStringify（canonical JSON）', () => {
  it('对象键序无关：键序不同的同构对象序列化一致', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: [3, 4] } })).toBe(
      stableStringify({ a: { c: [3, 4], d: 2 }, b: 1 }),
    );
  });

  it('数组保持原序（消息顺序是缓存字节的一部分）', () => {
    expect(stableStringify([1, 2, 3])).not.toBe(stableStringify([3, 2, 1]));
  });

  it('null/undefined 归一为 null 字符串', () => {
    expect(stableStringify(undefined)).toBe('null');
    expect(stableStringify(null)).toBe('null');
  });
});

describe('buildToolSnapshot（保序 + 剥函数）', () => {
  it('保留 Object.keys 原序（顺序本身是缓存字节的一部分）', () => {
    const tools = {
      zz_tool: { description: 'last', execute: async () => 'x' },
      aa_tool: { description: 'first', inputSchema: { type: 'object' }, execute: async () => 'y' },
    };
    const snap = buildToolSnapshot(tools);
    expect(snap.order).toEqual(['zz_tool', 'aa_tool']);
    expect(snap.items[0].name).toBe('zz_tool');
  });

  it('剥离 execute 函数、保留 description/inputSchema', () => {
    const snap = buildToolSnapshot({
      read_file: {
        description: '读文件',
        inputSchema: { type: 'object', properties: { p: { type: 'string' } } },
        execute: async () => 'content',
      },
    });
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0].description).toBe('读文件');
    expect(snap.items[0].inputSchema).toEqual({ type: 'object', properties: { p: { type: 'string' } } });
    expect(JSON.stringify(snap)).not.toContain('execute');
  });
});

describe('buildRequestSnapshot（hash 与 params 白名单）', () => {
  const base = {
    meta: { threadId: 't1', seq: 1, label: 'first', modelId: 'm1', ts: 1_700_000_000_000 },
    tools: { a: { description: 'a', execute: async () => 1 }, b: { description: 'b', execute: async () => 2 } },
    system: 'SYS',
    messages: [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: [{ type: 'text', text: 'yo' }] },
    ],
    params: { temperature: 0.7, maxRetries: 0, providerOptions: { deepseek: { thinking: 'high' } }, abortSignal: new AbortController().signal },
  };

  it('hash 覆盖 tools/system/逐条消息', () => {
    const snap = buildRequestSnapshot(base);
    expect(snap.hashes.tools).toHaveLength(10);
    expect(snap.hashes.system).toHaveLength(10);
    expect(snap.hashes.msgs).toHaveLength(2);
  });

  it('params 白名单：函数与未列字段不落盘', () => {
    const snap = buildRequestSnapshot({ ...base, params: { ...base.params, execute: async () => 1, secretHeader: 'x' } });
    expect(snap.params).toEqual({
      temperature: 0.7,
      maxRetries: 0,
      providerOptions: { deepseek: { thinking: 'high' } },
    });
  });

  it('tools 内容变化 → toolsHash 变化；messages 追加 → 新增 hash 不影响既有', () => {
    const s1 = buildRequestSnapshot(base);
    const s2 = buildRequestSnapshot({
      ...base,
      tools: { ...base.tools, a: { description: 'a Changed', execute: async () => 1 }, b: { description: 'b', execute: async () => 2 } },
    });
    expect(s1.hashes.tools).not.toBe(s2.hashes.tools);
    const s3 = buildRequestSnapshot({ ...base, messages: [...base.messages, { role: 'user', content: 'next' }] });
    expect(s3.hashes.msgs.slice(0, 2)).toEqual(s1.hashes.msgs);
    expect(s3.hashes.msgs).toHaveLength(3);
  });
});

describe('writeRequestDump（开关/落盘/轮转/index.log）', () => {
  const meta = { threadId: 'thread-x', seq: 1, label: 'first', modelId: 'm', ts: 1_700_000_000_000 };
  const makeSnap = () =>
    buildRequestSnapshot({
      meta,
      tools: { a: { description: 'a', execute: async () => 1 } },
      system: 'S',
      messages: [{ role: 'user', content: 'hi' }],
      params: { temperature: 1 },
    });

  afterEach(async () => {
    delete process.env.YUNA_PREFIX_DUMP_DIR;
  });

  it('未启用（无环境变量）时零副作用', async () => {
    delete process.env.YUNA_PREFIX_DUMP_DIR;
    expect(isPrefixDumpEnabled()).toBe(false);
    expect(resolvePrefixDumpDir()).toBe('');
    await writeRequestDump(makeSnap());
  });

  it('启用后落盘 + index.log 追加 + 文件名含 seq/label', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'prefix-dump-'));
    process.env.YUNA_PREFIX_DUMP_DIR = dir;
    expect(isPrefixDumpEnabled()).toBe(true);
    const snap = makeSnap();
    await writeRequestDump(snap);
    const files = await readdir(path.join(dir, 'thread-x'));
    expect(files.some((f) => f.endsWith('.json'))).toBe(true);
    expect(files.some((f) => f.includes('first'))).toBe(true);
    const idx = await readFile(path.join(dir, 'thread-x', 'index.log'), 'utf8');
    expect(idx).toContain('seq=1');
    expect(idx).toContain('label=first');
    expect(idx).toContain('toolsHash=');
    const written = JSON.parse(await readFile(path.join(dir, 'thread-x', files.find((f) => f.endsWith('.json'))!), 'utf8'));
    expect(written.meta.threadId).toBe('thread-x');
    expect(written.system).toBe('S');
    await rm(dir, { recursive: true, force: true });
  });

  it('落盘前脱敏凭据形态', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'prefix-redact-'));
    process.env.YUNA_PREFIX_DUMP_DIR = dir;
    const secret = 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const snap = buildRequestSnapshot({
      meta,
      tools: {},
      system: `api key=${secret}`,
      messages: [],
      params: {},
    });
    await writeRequestDump(snap);
    const files = await readdir(path.join(dir, 'thread-x'));
    const raw = await readFile(
      path.join(dir, 'thread-x', files.find((f) => f.endsWith('.json'))!),
      'utf8',
    );
    expect(raw).not.toContain(secret);
    expect(raw).toContain('***');
    await rm(dir, { recursive: true, force: true });
  });

  it('轮转：超过 KEEP 上限后删除最旧快照', async () => {    const dir = await mkdtemp(path.join(tmpdir(), 'prefix-rotate-'));
    process.env.YUNA_PREFIX_DUMP_DIR = dir;
    for (let i = 1; i <= PREFIX_DUMP_KEEP_PER_THREAD + 5; i += 1) {
      await writeRequestDump(buildRequestSnapshot({ ...makeSnap(), meta: { ...meta, seq: i } }));
    }
    const threadDir = path.join(dir, 'thread-x');
    const jsons = (await readdir(threadDir)).filter((f) => f.endsWith('.json'));
    expect(jsons.length).toBe(PREFIX_DUMP_KEEP_PER_THREAD);
    // 最旧的 seq=1..5 已被删除
    expect(jsons.some((f) => f.startsWith('001-'))).toBe(false);
    expect(jsons.some((f) => f.startsWith('006-'))).toBe(true);
    // info 索引必须随轮转同步清理：只保留仍存在快照的摘要行
    const indexLines = (await readFile(path.join(threadDir, 'index.log'), 'utf8'))
      .split('\n')
      .filter((line) => line.trim());
    expect(indexLines).toHaveLength(PREFIX_DUMP_KEEP_PER_THREAD);
    expect(indexLines.some((line) => line.startsWith('seq=1 '))).toBe(false);
    expect(indexLines.some((line) => line.startsWith('seq=5 '))).toBe(false);
    expect(indexLines[0]).toContain('seq=6 ');
    await rm(dir, { recursive: true, force: true });
  });

  it('并发写入同一线程：索引行数与存活快照数保持一致', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'prefix-rotate-concurrent-'));
    process.env.YUNA_PREFIX_DUMP_DIR = dir;
    const total = PREFIX_DUMP_KEEP_PER_THREAD + 7;
    await Promise.all(
      Array.from({ length: total }, (_, i) =>
        writeRequestDump(buildRequestSnapshot({ ...makeSnap(), meta: { ...meta, seq: i + 1 } })),
      ),
    );
    const threadDir = path.join(dir, 'thread-x');
    const jsons = (await readdir(threadDir)).filter((f) => f.endsWith('.json'));
    const indexLines = (await readFile(path.join(threadDir, 'index.log'), 'utf8'))
      .split('\n')
      .filter((line) => line.trim());
    expect(jsons).toHaveLength(PREFIX_DUMP_KEEP_PER_THREAD);
    expect(indexLines).toHaveLength(jsons.length);
    await rm(dir, { recursive: true, force: true });
  });

  it('snapshotFileName：时间戳冒号替换（Windows 文件名合法）', () => {
    const name = snapshotFileName(meta);
    expect(name).not.toContain(':');
    expect(name).toMatch(/^001-.*-first\.json$/);
  });

  it('indexLogLine：tools 顺序 hash 单列（顺序漂移可观测）', () => {
    const snap = makeSnap();
    const line = indexLogLine(snap);
    expect(line).toContain('toolsOrder=');
  });

  it('rotateOldDumps 对空目录/缺失目录静默', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'prefix-empty-'));
    await mkdir(path.join(dir, 'sub'), { recursive: true });
    await rotateOldDumps(path.join(dir, 'sub'));
    await rotateOldDumps(path.join(dir, 'not-exist'));
    await rm(dir, { recursive: true, force: true });
  });

  it('dumpWireRequest：落盘 wire 目录 + index.log；未启用零副作用', async () => {
    delete process.env.YUNA_PREFIX_DUMP_DIR;
    await dumpWireRequest({ label: 'Model.doStream', url: 'http://x/v1', attempt: 1, body: '{"a":1}' });
    const dir = await mkdtemp(path.join(tmpdir(), 'wire-dump-'));
    process.env.YUNA_PREFIX_DUMP_DIR = dir;
    await dumpWireRequest({ label: 'Model.doStream', url: 'http://x/v1', attempt: 1, body: '{"a":1}' });
    await dumpWireRequest({ label: 'Model.doStream', url: 'http://x/v1', attempt: 1, body: '{"a":2}' });
    const labelDir = path.join(dir, WIRE_DUMP_SUBDIR, 'Model.doStream');
    const files = (await readdir(labelDir)).filter((f) => f.endsWith('.json'));
    expect(files).toHaveLength(2);
    const idx = await readFile(path.join(labelDir, 'index.log'), 'utf8');
    expect(idx.match(/bodyHash=/g)?.length).toBe(2);
    await rm(dir, { recursive: true, force: true });
  });
});
