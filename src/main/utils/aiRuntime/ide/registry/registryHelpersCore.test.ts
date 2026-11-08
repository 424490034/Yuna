import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { AgentRegistryCore } from './agentRegistryCore';
import {
  artifactsDirsFromRegistry,
  hasResolvableTranscript,
  registerArtifactsDir,
  resetRegisteredArtifactDirsForTests,
  sessionFilesFromDisk,
} from './registryHelpersCore';

describe('artifactsDirsFromRegistry', () => {
  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
    resetRegisteredArtifactDirsForTests();
  });

  it('preferredDir 首位 + 每 ref 双候选 + 去重', () => {
    const registry = AgentRegistryCore.global();
    registry.register({ id: 'a', displayName: 'a', kind: 'sub', artifactsDir: '/art/a', sessionFile: '/sess/a.md' });
    // info artifactsDir '/sess' 与 sessionFile 所在目录 '/sess' 同值 → 去重为一项
    registry.register({ id: 'b', displayName: 'b', kind: 'sub', artifactsDir: '/sess', sessionFile: '/sess/b.md' });
    const dirs = artifactsDirsFromRegistry({ preferredDir: '/pref' });
    expect(dirs[0]).toBe('/pref');
    expect(dirs).toContain('/art/a');
    expect(dirs).toContain('/sess');
    expect(new Set(dirs).size).toBe(dirs.length);
  });

  it('会话文件去 .jsonl 后缀推导工件目录（spec 语义）', () => {
    const registry = AgentRegistryCore.global();
    registry.register({ id: 'a', displayName: 'a', kind: 'sub', sessionFile: '/art/AgentA.jsonl' });
    // info slice(0,-6) 去 `.jsonl` → `/art/AgentA`（每 agent 目录）
    expect(artifactsDirsFromRegistry()).toContain('/art/AgentA');
  });

  it('registerArtifactsDir 追加目录并可重置', () => {
    const off = registerArtifactsDir('/extra');
    expect(artifactsDirsFromRegistry()).toContain('/extra');
    off();
    expect(artifactsDirsFromRegistry()).not.toContain('/extra');
  });
});

describe('sessionFilesFromDisk', () => {
  let dir = '';

  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
    resetRegisteredArtifactDirsForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-registry-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('递归 first-hit；排除 __advisor*；仅 .md/.jsonl', async () => {
    fs.writeFileSync(path.join(dir, 'a.md'), 'x');
    fs.writeFileSync(path.join(dir, 'a.transcript.md'), 'trace');
    fs.writeFileSync(path.join(dir, '__advisor-x.md'), 'x');
    fs.writeFileSync(path.join(dir, 'note.txt'), 'x');
    fs.mkdirSync(path.join(dir, 'sub'));
    fs.writeFileSync(path.join(dir, 'sub', 'b.md'), 'x');
    fs.writeFileSync(path.join(dir, 'sub', 'c.jsonl'), '{}');
    registerArtifactsDir(dir);
    const found = await sessionFilesFromDisk();
    expect([...found.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(found.get('a')).toBe(path.join(dir, 'a.md'));
    expect(found.get('b')).toBe(path.join(dir, 'sub', 'b.md'));
  });

  it('深度上限：超过 8 层的 transcript 不返回', async () => {
    const deep = path.join(dir, ...Array.from({ length: 9 }, (_, i) => `d${i + 1}`));
    fs.mkdirSync(deep, { recursive: true });
    fs.writeFileSync(path.join(deep, 'deep.md'), 'x');
    fs.writeFileSync(path.join(dir, 'shallow.md'), 'x');
    registerArtifactsDir(dir);
    const found = await sessionFilesFromDisk();
    expect(found.has('shallow')).toBe(true);
    expect(found.has('deep')).toBe(false);
  });

  it('不可读目录静默跳过', async () => {
    registerArtifactsDir(path.join(dir, 'missing'));
    await expect(sessionFilesFromDisk()).resolves.toBeInstanceOf(Map);
  });
});

describe('hasResolvableTranscript', () => {
  let dir = '';

  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
    resetRegisteredArtifactDirsForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-registry-has-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('登记 ref 的 sessionFile 可读时返回 true', async () => {
    const file = path.join(dir, 'a.json');
    fs.writeFileSync(file, '{}');
    AgentRegistryCore.global().register({ id: 'a', displayName: 'a', kind: 'sub', sessionFile: file });
    expect(await hasResolvableTranscript('a')).toBe(true);
  });

  it('磁盘 transcript 兜底命中（大小写不敏感）', async () => {
    fs.writeFileSync(path.join(dir, 'sub1.jsonl'), '{}');
    registerArtifactsDir(dir);
    expect(await hasResolvableTranscript('SUB1')).toBe(true);
  });

  it('运行轨迹 transcript 也可作为可恢复依据', async () => {
    fs.writeFileSync(path.join(dir, 'sub2.transcript.md'), '[tool] read');
    registerArtifactsDir(dir);
    expect(await hasResolvableTranscript('SUB2')).toBe(true);
  });

  it('不可读路径返回 false 且不抛', async () => {
    AgentRegistryCore.global().register({ id: 'x', displayName: 'x', kind: 'sub', sessionFile: path.join(dir, 'gone.json') });
    await expect(hasResolvableTranscript('x')).resolves.toBe(false);
    await expect(hasResolvableTranscript('nope')).resolves.toBe(false);
  });

  it('advisor ref 不作为对等方命中', async () => {
    const file = path.join(dir, 'adv.json');
    fs.writeFileSync(file, '{}');
    AgentRegistryCore.global().register({ id: 'adv', displayName: 'a', kind: 'advisor', sessionFile: file });
    expect(await hasResolvableTranscript('adv')).toBe(false);
  });
});
