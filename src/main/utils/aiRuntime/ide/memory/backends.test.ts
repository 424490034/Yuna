import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { createOffBackend } from './offBackend';
import { createLocalBackend } from './localBackend';
import { createMnemopiBackend, findMnemopiHitById, resolveMnemopiBank } from './mnemopiBackend';

describe('memory backends', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mem-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('off 全 no-op', async () => {
    const backend = createOffBackend();
    expect(await backend.buildDeveloperInstructions(dir, dir)).toBeUndefined();
    expect((await backend.search!({ agentDir: dir, cwd: dir }, 'q')).count).toBe(0);
    expect((await backend.save!({ agentDir: dir, cwd: dir }, { content: 'x' })).stored).toBe(0);
    expect((await backend.status!({ agentDir: dir, cwd: dir })).active).toBe(false);
  });

  it('local 读写 memdir（save → search）', async () => {
    const backend = createLocalBackend();
    const saved = await backend.save!({ agentDir: dir, cwd: dir }, { content: '用户偏好深色主题' });
    expect(saved.stored).toBeGreaterThan(0);
    const result = await backend.search!({ agentDir: dir, cwd: dir }, '深色');
    expect(result.count).toBeGreaterThan(0);
    await backend.clear(dir, dir);
    const after = await backend.search!({ agentDir: dir, cwd: dir }, '深色');
    expect(after.count).toBe(0);
  });

  it('mnemopi 三种 bank scoping 隔离', async () => {
    expect(resolveMnemopiBank('global', 'C:/a')).toBe('global');
    expect(resolveMnemopiBank('per-project', 'C:/a')).toBe(resolveMnemopiBank('per-project', 'C:\\a'));
    expect(resolveMnemopiBank('per-project', 'C:/a')).not.toBe(resolveMnemopiBank('per-project', 'C:/b'));

    const globalBackend = createMnemopiBackend({ bankScoping: 'global' });
    await globalBackend.save!({ agentDir: dir, cwd: 'C:/a' }, { content: '全局记忆' });
    expect((await globalBackend.search!({ agentDir: dir, cwd: 'C:/b' }, '全局')).count).toBe(1);

    const perProject = createMnemopiBackend({ bankScoping: 'per-project' });
    await perProject.save!({ agentDir: dir, cwd: 'C:/a' }, { content: '项目A记忆' });
    expect((await perProject.search!({ agentDir: dir, cwd: 'C:/a' }, '项目A')).count).toBe(1);
    expect((await perProject.search!({ agentDir: dir, cwd: 'C:/b' }, '项目A')).count).toBe(0);
  });

  it('findMnemopiHitById：结构化命中携带 bank/store/时间戳；未命中 undefined', async () => {
    const backend = createMnemopiBackend({ bankScoping: 'per-project' });
    const saved = await backend.save!({ agentDir: dir, cwd: 'C:/a' }, { content: '结构化记忆正文', source: 'unit-test' });
    const id = saved.ids?.[0];
    expect(id).toBeDefined();
    const hit = await findMnemopiHitById(dir, 'C:/a', id ?? '');
    expect(hit?.bank).toBe(resolveMnemopiBank('per-project', 'C:/a'));
    expect(hit?.store).toContain('mnemopi');
    expect(hit?.row.id).toBe(id);
    expect(hit?.row.content).toBe('结构化记忆正文');
    expect(hit?.row.source).toBe('unit-test');
    expect(typeof hit?.row.timestamp).toBe('string');
    // info 存储形态未携带的字段按省略处理（不虚构元数据）
    expect(hit?.row.memory_type).toBeUndefined();
    expect(hit?.row.importance).toBeUndefined();
    // info 未命中返回 undefined（调用方按 not-found 报错）
    expect(await findMnemopiHitById(dir, 'C:/a', 'missing-id')).toBeUndefined();
  });
});
