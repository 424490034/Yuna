/**
 * @jest-environment node
 */
// info FileGenerator 单元测试
// info 验证生成内容包含 IDENTITY.md，且写入到解析后的 OpenClaw workspace 目录

jest.mock('../workspaceResolver', () => ({
  resolveAiKKWorkspaceDir: jest.fn(),
}));

// info Mock agent-config（identityMd 复用了 generateIdentityMdContent，这里提供等价实现）
jest.mock('../../../../../../openclaw/utils/agent-config', () => ({
  generateIdentityMdContent: jest.fn(
    (identity: { name?: string; theme?: string }): string => {
      const lines: string[] = [];
      if (identity.name) {
        lines.push(`# ${identity.name}`);
        lines.push('');
      }
      if (identity.theme) {
        lines.push(identity.theme);
        lines.push('');
      }
      return lines.join('\n');
    },
  ),
}));

// info Mock paths（paths.ts 使用 import.meta.url，jest CJS 环境无法解析）
jest.mock('../../../../../../openclaw/utils/paths', () => {
  const { homedir } = jest.requireActual<typeof import('os')>('os');
  return {
    expandPath: (raw: string): string => raw.replace('~', homedir()),
  };
});

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FileGenerator } from '../fileGenerator';
import { resolveAiKKWorkspaceDir } from '../workspaceResolver';

const mockedResolve = resolveAiKKWorkspaceDir as jest.Mock;

/** 构造最小 aiKK 配置 */
function buildConfig() {
  return {
    petName: '小助手',
    userName: '主人',
    personality: { preset: 'sweet' } as const,
  };
}

describe('FileGenerator', () => {
  let tempDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  it('generate 输出包含 identityMd 内容', () => {
    const files = FileGenerator.generate(buildConfig());

    expect(files.identityMd).toContain('# 小助手');
    expect(files.identityMd).toContain('主人');
  });

  it('writeFiles 将 IDENTITY.md 写入解析后的 workspace 目录', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aikk-test-'));
    mockedResolve.mockResolvedValue(tempDir);

    const result = await FileGenerator.writeFiles(buildConfig(), {
      overwrite: true,
      backup: false,
    });

    expect(result.success).toBe(true);
    const identityPath = path.join(tempDir, 'IDENTITY.md');
    expect(result.written).toContain(identityPath);

    const content = await fs.readFile(identityPath, 'utf-8');
    expect(content).toContain('# 小助手');
  });

  it('ensureFiles 写入 AGENTS/SOUL/USER/IDENTITY 四件套', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aikk-test-'));
    mockedResolve.mockResolvedValue(tempDir);

    const result = await FileGenerator.ensureFiles(buildConfig());

    expect(result.success).toBe(true);
    for (const name of ['AGENTS.md', 'SOUL.md', 'USER.md', 'IDENTITY.md']) {
      expect(result.written).toContain(path.join(tempDir, name));
    }
  });
});
