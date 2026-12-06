/**
 * @jest-environment node
 */
/**
 * workflowRuntimeCore 与 workflowRuntime 单元测试：三级优先顺序、空值跳过、PATH 注入。
 */
import path from 'node:path';

import {
  describeWorkflowRuntime,
  resolveWorkflowRuntime,
  type WorkflowRuntimeResolution,
} from '../workflowRuntimeCore';
import { buildWorkflowRuntimeEnv } from '../workflowRuntime';

describe('resolveWorkflowRuntime', () => {
  it('环境变量优先于其他来源', () => {
    const result = resolveWorkflowRuntime({
      envNode: '/env/node',
      userNode: '/user/node',
      miseNode: '/mise/node',
    });
    expect(result.source).toBe('env');
    expect(result.executable).toBe('/env/node');
    expect(result.candidates.map((candidate) => candidate.source)).toEqual(['env', 'user', 'mise']);
  });

  it('环境变量为空时回落用户 Node', () => {
    const result = resolveWorkflowRuntime({ envNode: '  ', userNode: '/user/node', miseNode: '/mise/node' });
    expect(result.source).toBe('user');
    expect(result.executable).toBe('/user/node');
  });

  it('仅 mise 可用时用 mise', () => {
    const result = resolveWorkflowRuntime({ envNode: null, userNode: null, miseNode: '/mise/node' });
    expect(result.source).toBe('mise');
    expect(result.executable).toBe('/mise/node');
  });

  it('全部缺失时返回空结果并保留候选说明', () => {
    const result = resolveWorkflowRuntime({});
    expect(result.source).toBeNull();
    expect(result.executable).toBeNull();
    expect(result.candidates).toHaveLength(3);
    expect(result.candidates.every((candidate) => candidate.executable === null)).toBe(true);
  });

  it('路径首尾空白被归一', () => {
    const result = resolveWorkflowRuntime({ envNode: '  /env/node  ' });
    expect(result.executable).toBe('/env/node');
  });
});

describe('describeWorkflowRuntime', () => {
  it('命中时说明来源与路径', () => {
    const resolution = resolveWorkflowRuntime({ userNode: '/usr/bin/node' });
    expect(describeWorkflowRuntime(resolution)).toBe('使用用户已安装 Node：/usr/bin/node');
  });

  it('全缺失时给出可读结论', () => {
    expect(describeWorkflowRuntime(resolveWorkflowRuntime({}))).toContain('未找到可用的 Node 运行时');
  });
});

describe('buildWorkflowRuntimeEnv', () => {
  /** 造解析结果 */
  function makeResolution(executable: string | null): WorkflowRuntimeResolution {
    return {
      source: executable ? 'user' : null,
      executable,
      candidates: [],
    };
  }

  it('把 Node 目录插到 PATH 前部', () => {
    const env = buildWorkflowRuntimeEnv(makeResolution('/opt/node/bin/node'), {
      PATH: ['/usr/bin', '/bin'].join(path.delimiter),
    });
    expect((env.PATH ?? '').split(path.delimiter)[0]).toBe(path.dirname('/opt/node/bin/node'));
  });

  it('已在 PATH 前部时不重复插入', () => {
    const nodeDir = path.dirname('/opt/node/bin/node');
    const original = [nodeDir, '/usr/bin'].join(path.delimiter);
    const env = buildWorkflowRuntimeEnv(makeResolution('/opt/node/bin/node'), { PATH: original });
    expect(env.PATH).toBe(original);
  });

  it('无运行时时不改动环境变量', () => {
    const base = { PATH: '/usr/bin' };
    expect(buildWorkflowRuntimeEnv(makeResolution(null), base)).toEqual(base);
  });

  it('不修改传入的基础环境对象', () => {
    const base = { PATH: '/usr/bin' };
    buildWorkflowRuntimeEnv(makeResolution('/opt/node/bin/node'), base);
    expect(base.PATH).toBe('/usr/bin');
  });
});
