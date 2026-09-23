/**
 * settingsActionsRpc.subagents.test — workspaceAgent:set subagents 元素归一测试
 * 覆盖：非法项剔除 / memoryScope 回退 / 合法项保留
 */

// info 隔离窗口模块重依赖链与工作区读取（本套件仅测归一逻辑路径）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
}));
// info 项目级配置根读取已迁移到 workspaceWindowRoots（窗口级工作区隔离）
jest.mock('../workspaceWindowRoots', () => ({
  readIdeRootForWindow: () => '/tmp/yuna-fake-ws',
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import settingsActionsRpc from '../settingsActionsRpc';

type Props = Parameters<typeof settingsActionsRpc>[0];

/** 构造 RPC 入参 */
function makeProps(action: string, payload: Record<string, unknown>): Props {
  return { requestBody: { body: { action, payload } } } as unknown as Props;
}

/** 读取 fake 工作区 agent.json（从 mock 路径映射到临时目录） */
let fakeWsDir: string;

beforeAll(async () => {
  fakeWsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-wsagent-'));
});

beforeEach(async () => {
  await fs.rm(fakeWsDir, { recursive: true, force: true });
  await fs.mkdir(path.join(fakeWsDir, '.yuna'), { recursive: true });
});

afterEach(async () => {
  // info 还原 mock 指向（doMock 作用域隔离，防泄漏到其他套件）
  jest.dontMock('../workspaceWindowRoots');
});

describe('workspaceAgent:set subagents 归一', () => {
  it('非法项剔除、memoryScope 非法回退 none、合法项保留', async () => {
    // info 动态重 mock：把 fake 工作区指向临时目录
    jest.doMock('../workspaceWindowRoots', () => ({
      readIdeRootForWindow: () => fakeWsDir,
    }));
    const { default: rpc } = await import('../settingsActionsRpc');

    const resp = await rpc(
      makeProps('workspaceAgent:set', {
        slice: {
          rules: [],
          skills: [],
          subagents: [
            {
              id: 'a1',
              name: 'good-agent',
              description: '正常',
              instructions: '指令',
              memoryScope: 'project',
              enabled: true,
            },
            { name: '缺id' },
            { id: 'a2' },
            'not-an-object',
            {
              id: 'a3',
              name: 'bad-scope',
              memoryScope: 'galaxy',
            },
          ],
        },
      }),
    );

    expect(resp.ok).toBe(true);
    const raw = await fs.readFile(path.join(fakeWsDir, '.yuna', 'agent.json'), 'utf8');
    const parsed = JSON.parse(raw) as { subagents: Array<Record<string, unknown>> };
    // info 缺 id 项以 name 兜底保留（允许仅 name）；缺 name/非法项仍剔除
    expect(parsed.subagents).toHaveLength(3);
    expect(parsed.subagents[0]?.name).toBe('good-agent');
    expect(parsed.subagents[0]?.memoryScope).toBe('project');
    expect(parsed.subagents[1]?.name).toBe('缺id');
    expect(parsed.subagents[2]?.name).toBe('bad-scope');
    expect(parsed.subagents[2]?.memoryScope).toBe('none');
  });
});
