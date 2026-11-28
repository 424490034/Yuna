import {
  formatInstanceOwner,
  isTaskCrossInstanceEnabled,
  renderCrossInstancePeerSummary,
  renderCrossInstanceRoster,
  resolveCrossInstanceTarget,
  resolveCrossInstanceUrl,
  toCrossInstancePeerView,
} from './crossInstanceCore';
import type { MeshPeer, MeshSubagent } from './meshProtocolCore';

// info 构造 mesh 名单条目
function makePeer(pid: number, agents: Array<{ id: string; status: string }> = []): MeshPeer {
  return {
    pid,
    sessionFile: `/s/${pid}.jsonl`,
    status: 'running',
    agents: agents.map((agent) => ({
      id: agent.id,
      status: agent.status as MeshSubagent['status'],
      sessionFile: `/s/${agent.id}.jsonl`,
      artifactsDir: `/s/${agent.id}`,
    })),
  };
}

describe('isTaskCrossInstanceEnabled', () => {
  it('缺省开启（task.crossInstance 默认 true）', () => {
    expect(isTaskCrossInstanceEnabled(undefined)).toBe(true);
    expect(isTaskCrossInstanceEnabled({})).toBe(true);
    expect(isTaskCrossInstanceEnabled({ 'task.crossInstance': true })).toBe(true);
    expect(isTaskCrossInstanceEnabled({ task: { crossInstance: true } })).toBe(true);
  });

  it('显式关闭 task.crossInstance 时退出', () => {
    expect(isTaskCrossInstanceEnabled({ 'task.crossInstance': false })).toBe(false);
    expect(isTaskCrossInstanceEnabled({ task: { crossInstance: false } })).toBe(false);
  });

  it('IRC 总线关闭时跨实例一并关闭', () => {
    expect(isTaskCrossInstanceEnabled({ 'irc.enabled': false })).toBe(false);
    expect(isTaskCrossInstanceEnabled({ irc: false })).toBe(false);
    expect(isTaskCrossInstanceEnabled({ irc: { enabled: false } })).toBe(false);
  });

  it('旧版 irc.mesh=false 视为退出，task.crossInstance 优先', () => {
    expect(isTaskCrossInstanceEnabled({ 'irc.mesh': false })).toBe(false);
    expect(isTaskCrossInstanceEnabled({ 'task.crossInstance': true, 'irc.mesh': false })).toBe(true);
  });
});

describe('resolveCrossInstanceTarget', () => {
  it('peers / pid / pid-id 与本地 id 判定', () => {
    expect(resolveCrossInstanceTarget('peers')).toEqual({ kind: 'peers' });
    expect(resolveCrossInstanceTarget('1002')).toEqual({ kind: 'remote', address: { pid: 1002 } });
    expect(resolveCrossInstanceTarget('1002/sub-1')).toEqual({
      kind: 'remote',
      address: { pid: 1002, id: 'sub-1' },
    });
    expect(resolveCrossInstanceTarget('ta-1')).toEqual({ kind: 'local' });
  });
});

describe('resolveCrossInstanceUrl', () => {
  it('pid 形 host 拆出子代理 id 与 JSON 提取段', () => {
    expect(resolveCrossInstanceUrl({ host: '1002', segments: [] })).toEqual({
      address: { pid: 1002 },
      segments: [],
    });
    expect(resolveCrossInstanceUrl({ host: '1002', segments: ['sub-1', 'reports', '0'] })).toEqual({
      address: { pid: 1002, id: 'sub-1' },
      segments: ['reports', '0'],
    });
  });

  it('非数字 host 不是跨实例目标', () => {
    expect(resolveCrossInstanceUrl({ host: 'ta-1', segments: [] })).toBeUndefined();
    expect(resolveCrossInstanceUrl({ host: 'peers', segments: [] })).toBeUndefined();
  });
});

describe('实例归属与呈现', () => {
  it('归属标签区分主代理与子代理', () => {
    expect(formatInstanceOwner({ pid: 1002 })).toBe('1002');
    expect(formatInstanceOwner({ pid: 1002, id: 'sub-1' })).toBe('1002/sub-1');
  });

  it('名单呈现本实例与其他实例，空名单给提示', () => {
    const roster = renderCrossInstanceRoster({
      localPid: 1001,
      peers: [toCrossInstancePeerView(makePeer(1002, [{ id: 'sub-1', status: 'idle' }]))],
    });
    expect(roster).toContain('本实例：1001');
    expect(roster).toContain('agent://1002');
    expect(roster).toContain('子代理 1 个');
    expect(renderCrossInstanceRoster({ localPid: 1001, peers: [] })).toContain('暂无其他实例');
  });

  it('单实例呈现含归属 pid 与子代理名单', () => {
    const summary = renderCrossInstancePeerSummary({
      localPid: 1001,
      peer: toCrossInstancePeerView(makePeer(1002, [{ id: 'sub-1', status: 'running' }])),
    });
    expect(summary).toContain('归属：agent://1002');
    expect(summary).toContain('agent://1002/sub-1');
  });

  it('视图剔除内部字段', () => {
    const view = toCrossInstancePeerView(makePeer(1002, [{ id: 'sub-1', status: 'idle' }]));
    expect(view).toEqual({
      pid: 1002,
      status: 'running',
      sessionFile: '/s/1002.jsonl',
      agents: [{ id: 'sub-1', status: 'idle' }],
    });
  });
});
