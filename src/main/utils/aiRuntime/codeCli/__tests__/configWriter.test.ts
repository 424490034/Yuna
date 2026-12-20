// info 配置事务写入测试（临时 homedir 隔离，验证写入/读取/删除/回滚）

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { CodeCli } from '../../../../../shared/types/codeCli';
import { writeConfigFiles, readConfigFile, readAllConfigFiles, deleteConfigFile } from '../configWriter';

// info 对 DSH 原子写包开真实实现包装，失败用例仅中断指定一次发布
jest.mock('@deepseek-ai/dsh-atomic-write', () => {
  const actual = jest.requireActual('@deepseek-ai/dsh-atomic-write');
  return {
    ...actual,
    writeFileAtomic: jest.fn(actual.writeFileAtomic),
  };
});

// info DSH 原子写 jest 替身
const dshWriteFileAtomic = writeFileAtomic as jest.MockedFunction<typeof writeFileAtomic>;

// info 将 homedir 重定向到临时目录，避免污染真实用户目录
let mockHomeDir = '';
jest.mock('node:os', () => ({
  ...jest.requireActual('node:os'),
  homedir: () => mockHomeDir,
}));

beforeEach(async () => {
  mockHomeDir = await fs.mkdtemp(join(tmpdir(), 'codecli-writer-'));
  const actual = jest.requireActual('@deepseek-ai/dsh-atomic-write') as typeof import('@deepseek-ai/dsh-atomic-write');
  dshWriteFileAtomic.mockReset();
  dshWriteFileAtomic.mockImplementation(actual.writeFileAtomic);
});

afterEach(async () => {
  await fs.rm(mockHomeDir, { recursive: true, force: true });
});

describe('writeConfigFiles', () => {
  it('成功写入配置到 homedir 对应路径', async () => {
    const result = await writeConfigFiles(CodeCli.CLAUDE_CODE, [
      { target: 'claude-settings', content: '{"env":{"CUSTOM":"x"}}\n' },
    ]);
    expect(result).toEqual({ ok: true });
    const content = await fs.readFile(join(mockHomeDir, '.claude', 'settings.json'), 'utf-8');
    expect(content).toContain('CUSTOM');
  });

  it('target 不属于 cliTool 时返回 ok:false', async () => {
    const result = await writeConfigFiles(CodeCli.CLAUDE_CODE, [
      { target: 'codex-config', content: 'x' },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('codex-config');
    }
  });

  it('重复 target 时返回 ok:false', async () => {
    const result = await writeConfigFiles(CodeCli.CLAUDE_CODE, [
      { target: 'claude-settings', content: 'a' },
      { target: 'claude-settings', content: 'b' },
    ]);
    expect(result.ok).toBe(false);
  });

  it('delete 变体删除已存在的文件', async () => {
    const authPath = join(mockHomeDir, '.codex', 'auth.json');
    await fs.mkdir(dirname(authPath), { recursive: true });
    await fs.writeFile(authPath, '{"auth_mode":"apikey"}');
    const result = await writeConfigFiles(CodeCli.OPENAI_CODEX, [
      { target: 'codex-auth', delete: true },
    ]);
    expect(result.ok).toBe(true);
    await expect(fs.access(authPath)).rejects.toThrow();
  });

  it('第二个文件写入失败时回滚第一个文件', async () => {
    const configPath = join(mockHomeDir, '.codex', 'config.toml');
    await fs.mkdir(dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, 'ORIGINAL-CONFIG');
    let writeCalls = 0;
    const actual = jest.requireActual('@deepseek-ai/dsh-atomic-write') as typeof import('@deepseek-ai/dsh-atomic-write');
    dshWriteFileAtomic.mockImplementation(async (filePath, content, options) => {
      writeCalls += 1;
      if (writeCalls === 2) {
        throw new Error('simulated atomic write failure');
      }
      await actual.writeFileAtomic(filePath, content, options);
    });
    const result = await writeConfigFiles(CodeCli.OPENAI_CODEX, [
      { target: 'codex-config', content: 'NEW-CONFIG' },
      { target: 'codex-auth', content: '{"auth_mode":"apikey"}' },
    ]);
    expect(result.ok).toBe(false);
    expect(await fs.readFile(configPath, 'utf-8')).toBe('ORIGINAL-CONFIG');
    expect(writeCalls).toBe(3);
  });
});

describe('readConfigFile / readAllConfigFiles', () => {
  it('读取不存在的文件返回 null', async () => {
    expect(await readConfigFile('claude-settings')).toBeNull();
  });

  it('readAllConfigFiles 仅收集存在的文件', async () => {
    const envPath = join(mockHomeDir, '.qwen', 'settings.json');
    await fs.mkdir(dirname(envPath), { recursive: true });
    await fs.writeFile(envPath, '{"env":{}}\n');
    const result = await readAllConfigFiles(['qwen-settings', 'pi-settings']);
    expect(result['qwen-settings']).toContain('env');
    expect(result['pi-settings']).toBeUndefined();
  });
});

describe('deleteConfigFile', () => {
  it('删除文件，不存在时静默成功', async () => {
    const settingsPath = join(mockHomeDir, '.pi', 'agent', 'settings.json');
    await fs.mkdir(dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, '{}');
    await deleteConfigFile('pi-settings');
    await expect(fs.access(settingsPath)).rejects.toThrow();
    await expect(deleteConfigFile('pi-settings')).resolves.toBeUndefined();
  });
});
