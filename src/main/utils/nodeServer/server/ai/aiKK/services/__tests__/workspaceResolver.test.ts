/**
 * @jest-environment node
 */
// info workspaceResolver 单元测试
// info 验证 aiKK 部署目标目录解析：绑定 Agent 时写入其 workspace（而非 agentDir），
// info 未绑定时写入 main agent 工作区，兜底 OpenClaw 默认工作区或用户显式配置目录

// info Mock listAgentsSnapshot（避免读取真实 openclaw 配置）
jest.mock('../../../../../../openclaw/utils/agent-config', () => ({
  listAgentsSnapshot: jest.fn(),
}));

// info Mock paths（paths.ts 使用 import.meta.url，jest CJS 环境无法解析）
jest.mock('../../../../../../openclaw/utils/paths', () => {
  const { homedir } = jest.requireActual<typeof import('os')>('os');
  return {
    expandPath: (raw: string): string => raw.replace('~', homedir()),
  };
});

import { homedir } from 'os';
import { listAgentsSnapshot } from '../../../../../../openclaw/utils/agent-config';
import type { AIKKConfig } from '../../../../../types/ai/aikkTypes';
import {
  DEFAULT_OPENCLAW_WORKSPACE,
  resolveAiKKWorkspaceDir,
} from '../workspaceResolver';

const mockedListAgentsSnapshot = listAgentsSnapshot as jest.Mock;

/** 构造最小 aiKK 配置 */
function buildConfig(partial: Partial<AIKKConfig> = {}): AIKKConfig {
  return {
    petName: '小助手',
    userName: '主人',
    personality: { preset: 'professional' },
    agentId: '',
    ...partial,
  };
}

describe('workspaceResolver', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('绑定 Agent 时返回该 Agent 的 workspace（而非 agentDir）', async () => {
    mockedListAgentsSnapshot.mockResolvedValue({
      agents: [
        {
          id: 'main',
          workspace: '~/.openclaw/workspace',
          agentDir: '~/.openclaw/agents/main/agent',
        },
        {
          id: 'sweet',
          workspace: '~/.openclaw/workspace-sweet',
          agentDir: '~/.openclaw/agents/sweet/agent',
        },
      ],
      defaultAgentId: 'main',
      defaultModelRef: null,
      configuredChannelTypes: [],
      channelOwners: {},
      channelAccountOwners: {},
    });

    const dir = await resolveAiKKWorkspaceDir(buildConfig({ agentId: 'sweet' }));

    /* expandPath 仅替换 ~ 不做分隔符规范化，期望值与真实行为保持一致 */
    expect(dir).toBe(`${homedir()}/.openclaw/workspace-sweet`);
    /* 关键断言：返回的是 workspace 目录，不是 agentDir 运行时目录 */
    expect(dir).not.toContain('agents');
  });

  it('未绑定 Agent 时返回 main agent 的 workspace', async () => {
    mockedListAgentsSnapshot.mockResolvedValue({
      agents: [
        {
          id: 'main',
          workspace: '~/.openclaw/workspace',
          agentDir: '~/.openclaw/agents/main/agent',
        },
      ],
      defaultAgentId: 'main',
      defaultModelRef: null,
      configuredChannelTypes: [],
      channelOwners: {},
      channelAccountOwners: {},
    });

    const dir = await resolveAiKKWorkspaceDir(buildConfig({ agentId: '' }));

    expect(dir).toBe(`${homedir()}/.openclaw/workspace`);
  });

  it('绑定的 Agent 不存在时兜底 OpenClaw 默认工作区', async () => {
    mockedListAgentsSnapshot.mockResolvedValue({
      agents: [
        {
          id: 'main',
          workspace: '~/.openclaw/workspace',
          agentDir: '~/.openclaw/agents/main/agent',
        },
      ],
      defaultAgentId: 'main',
      defaultModelRef: null,
      configuredChannelTypes: [],
      channelOwners: {},
      channelAccountOwners: {},
    });

    const dir = await resolveAiKKWorkspaceDir(buildConfig({ agentId: 'missing' }));

    expect(dir).toBe(`${homedir()}/.openclaw/workspace`);
  });

  it('Agent 快照获取失败时兜底 OpenClaw 默认工作区', async () => {
    mockedListAgentsSnapshot.mockRejectedValue(new Error('snapshot failed'));

    const dir = await resolveAiKKWorkspaceDir(buildConfig());

    expect(dir).toBe(expandHome(DEFAULT_OPENCLAW_WORKSPACE));
  });

  it('未绑定 Agent 且 main agent 无 workspace 字段时兜底默认工作区', async () => {
    mockedListAgentsSnapshot.mockResolvedValue({
      agents: [
        {
          id: 'main',
          workspace: '',
          agentDir: '~/.openclaw/agents/main/agent',
        },
      ],
      defaultAgentId: 'main',
      defaultModelRef: null,
      configuredChannelTypes: [],
      channelOwners: {},
      channelAccountOwners: {},
    });

    const dir = await resolveAiKKWorkspaceDir(buildConfig({ agentId: '' }));

    expect(dir).toBe(expandHome(DEFAULT_OPENCLAW_WORKSPACE));
  });

  it('绑定 Agent 存在但 workspace 缺失时兜底默认工作区', async () => {
    mockedListAgentsSnapshot.mockResolvedValue({
      agents: [
        {
          id: 'main',
          workspace: '~/.openclaw/workspace',
          agentDir: '~/.openclaw/agents/main/agent',
        },
        {
          id: 'sweet',
          workspace: '',
          agentDir: '~/.openclaw/agents/sweet/agent',
        },
      ],
      defaultAgentId: 'main',
      defaultModelRef: null,
      configuredChannelTypes: [],
      channelOwners: {},
      channelAccountOwners: {},
    });

    const dir = await resolveAiKKWorkspaceDir(buildConfig({ agentId: 'sweet' }));

    expect(dir).toBe(expandHome(DEFAULT_OPENCLAW_WORKSPACE));
  });

  it('用户显式配置了非默认目录时尊重该配置', async () => {
    mockedListAgentsSnapshot.mockRejectedValue(new Error('snapshot failed'));

    const dir = await resolveAiKKWorkspaceDir(
      buildConfig({ workspaceDir: '~/my-custom-workspace' }),
    );

    expect(dir).toBe(`${homedir()}/my-custom-workspace`);
  });
});

/** 展开 ~ 前缀，用于断言默认工作区常量 */
function expandHome(raw: string): string {
  return raw.replace('~', homedir());
}
