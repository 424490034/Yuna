/**
 * @jest-environment node
 */
// info DeployService 单元测试
// info 验证 P4 修复：部署时仅当 Agent identity 实际变化才调用 updateAgentConfig，
// info 避免每次部署都重写 openclaw.json

jest.mock('../workspaceResolver', () => ({
  resolveAiKKWorkspaceDir: jest.fn(),
}));

jest.mock('../../../../../../openclaw/utils/agent-config', () => ({
  listAgentsSnapshot: jest.fn(),
  updateAgentConfig: jest.fn(),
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

jest.mock('../configService', () => ({
  ConfigService: {
    getInstance: jest.fn(),
  },
}));

jest.mock('../fileGenerator', () => ({
  FileGenerator: {
    ensureFiles: jest.fn(),
  },
}));

jest.mock('../personalitySyncService', () => ({
  PersonalitySyncService: {
    getInstance: jest.fn(),
  },
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  listAgentsSnapshot,
  updateAgentConfig,
} from '../../../../../../openclaw/utils/agent-config';
import { ConfigService } from '../configService';
import { DeployService } from '../deployService';
import { FileGenerator } from '../fileGenerator';
import { buildIdentityTheme } from '../../generators/identityMd';
import { PersonalitySyncService } from '../personalitySyncService';
import { resolveAiKKWorkspaceDir } from '../workspaceResolver';

const mockedList = listAgentsSnapshot as jest.Mock;
const mockedUpdate = updateAgentConfig as jest.Mock;
const mockedResolve = resolveAiKKWorkspaceDir as jest.Mock;
const mockedEnsure = FileGenerator.ensureFiles as jest.Mock;
const mockedSync = PersonalitySyncService.getInstance as jest.Mock;

/** 构造绑定了 Agent 的 aiKK 配置 */
function buildConfig() {
  return {
    petName: '小助手',
    userName: '主人',
    personality: { preset: 'professional' } as const,
    agentId: 'sweet',
  };
}

describe('DeployService', () => {
  let tempDir: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aikk-deploy-'));
    mockedResolve.mockResolvedValue(tempDir);
    mockedEnsure.mockResolvedValue({ success: true, written: [], files: {} });
    mockedSync.mockReturnValue({
      sync: jest.fn().mockResolvedValue({ success: false, writtenFiles: [] }),
    });
    (ConfigService.getInstance as jest.Mock).mockReturnValue({
      getConfig: jest.fn(() => buildConfig()),
    });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('Agent 尚无 identity 时执行同步', async () => {
    /* 快照中 agent 无 identity 字段 */
    mockedList.mockResolvedValue({
      agents: [
        {
          id: 'sweet',
          name: 'sweet',
          isDefault: false,
          workspace: tempDir,
          agentDir: path.join(os.tmpdir(), 'agents/sweet'),
        },
      ],
    });

    const result = await DeployService.getInstance().deploy({ force: true });

    expect(result.success).toBe(true);
    expect(mockedUpdate).toHaveBeenCalledWith({
      agentId: 'sweet',
      identity: {
        name: '小助手',
        theme: expect.any(String),
      },
    });
  });

  it('identity 未变化时跳过同步（不重写 openclaw.json）', async () => {
    const theme = buildIdentityTheme('主人', { preset: 'professional' });
    mockedList.mockResolvedValue({
      agents: [
        {
          id: 'sweet',
          name: 'sweet',
          isDefault: false,
          workspace: tempDir,
          agentDir: path.join(os.tmpdir(), 'agents/sweet'),
          identity: { name: '小助手', theme },
        },
      ],
    });

    const result = await DeployService.getInstance().deploy({ force: true });

    expect(result.success).toBe(true);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('identity 变化时重新同步', async () => {
    mockedList.mockResolvedValue({
      agents: [
        {
          id: 'sweet',
          name: 'sweet',
          isDefault: false,
          workspace: tempDir,
          agentDir: path.join(os.tmpdir(), 'agents/sweet'),
          identity: { name: '旧名字', theme: '旧的性格描述' },
        },
      ],
    });

    const result = await DeployService.getInstance().deploy({ force: true });

    expect(result.success).toBe(true);
    expect(mockedUpdate).toHaveBeenCalledTimes(1);
  });

  it('未绑定 Agent 时不调用身份同步', async () => {
    (ConfigService.getInstance as jest.Mock).mockReturnValue({
      getConfig: jest.fn(() => ({ ...buildConfig(), agentId: '' })),
    });

    const result = await DeployService.getInstance().deploy({ force: true });

    expect(result.success).toBe(true);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('快照获取失败时身份同步失败不阻塞部署', async () => {
    mockedList.mockRejectedValue(new Error('snapshot failed'));

    const result = await DeployService.getInstance().deploy({ force: true });

    expect(result.success).toBe(true);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });
});
