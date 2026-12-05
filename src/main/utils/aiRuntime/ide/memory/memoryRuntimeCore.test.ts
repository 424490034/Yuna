import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  MemoryRuntimeCore,
  clearPersistedRecall,
  commitRecall,
  findPersistedRecall,
  persistRecall,
  redactMemoryTextFields,
} from './memoryRuntimeCore';
import { createMemoryPromptPreparation } from './memoryBackendTypes';

describe('memoryRuntimeCore recall + redact', () => {
  beforeEach(() => {
    clearPersistedRecall();
  });

  it('persistRecall / findPersistedRecall：同一 key 字节稳定', () => {
    persistRecall('t1', '{"memories":["a"]}');
    const first = findPersistedRecall('t1');
    const second = findPersistedRecall('t1');
    expect(first).toBe('{"memories":["a"]}');
    expect(second).toBe(first);
  });

  it('commitRecall：代际门阻止旧代写入', () => {
    const stale = createMemoryPromptPreparation({ context: 'old' });
    createMemoryPromptPreparation({ context: 'new' });
    expect(commitRecall('k', stale, 'stale-bytes')).toBe(false);
    expect(findPersistedRecall('k')).toBeUndefined();
  });

  it('commitRecall：当前代成功写入', () => {
    const current = createMemoryPromptPreparation({ context: 'v' });
    expect(commitRecall('k2', current, 'bytes-2')).toBe(true);
    expect(findPersistedRecall('k2')).toBe('bytes-2');
  });

  it('redactMemoryTextFields：token / 关键词 / JWT 脱敏', () => {
    const text = 'key sk-abcdef1234567890 and password: hunter2 and jwt eyJhbGciOi.eyJzdWIi.SflKxwRJSM';
    const redacted = redactMemoryTextFields(text);
    expect(redacted).not.toContain('sk-abcdef1234567890');
    expect(redacted).not.toContain('hunter2');
    expect(redacted).not.toContain('eyJhbGciOi.eyJzdWIi.SflKxwRJSM');
    expect(redacted).toContain('[redacted-token]');
    expect(redacted).toContain('[redacted-jwt]');
    expect(redacted).toContain('[redacted]');
  });
});

describe('memoryRuntimeCore 子代理深度透传', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mem-runtime-'));
    const memoryDir = path.join(dir, '.yuna', 'memory');
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, 'MEMORY.md'), '- [偏好](pref.md) - 深色主题', 'utf-8');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('start 注入 taskDepth>0 后输出子代理指令', async () => {
    const runtime = new MemoryRuntimeCore({ 'memory.backend': 'local' });
    await runtime.start({ cwd: dir, agentDir: dir, taskDepth: 2 });
    const instructions = await runtime.buildDeveloperInstructions(dir, dir);
    expect(instructions).toContain('MEMORY（子代理）');
    expect(instructions).toContain('taskDepth=2');
  });

  it('缺省 taskDepth=0 维持既有位置参数调用结果', async () => {
    const runtime = new MemoryRuntimeCore({ 'memory.backend': 'local' });
    await runtime.start({ cwd: dir, agentDir: dir, taskDepth: 0 });
    const instructions = await runtime.buildDeveloperInstructions(dir, dir);
    expect(instructions).toBe('- [偏好](pref.md) - 深色主题');
  });

  it('未 start 时按顶层 0 处理（兼容旧调用）', async () => {
    const runtime = new MemoryRuntimeCore({ 'memory.backend': 'local' });
    const instructions = await runtime.buildDeveloperInstructions(dir, dir);
    expect(instructions).toBe('- [偏好](pref.md) - 深色主题');
  });
});
