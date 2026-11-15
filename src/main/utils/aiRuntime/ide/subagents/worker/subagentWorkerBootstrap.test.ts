/**
 * @jest-environment node
 */
// info subagentWorkerBootstrap 单元测试 — workerData 归一与 userData 环境注入

import {
  applySubagentWorkerBootstrap,
  createSubagentWorkerBootstrap,
  readSubagentWorkerBootstrap,
} from './subagentWorkerBootstrap';

describe('subagentWorkerBootstrap', () => {
  it('读取 workerData 中的 userData 目录并忽略非法值', () => {
    expect(readSubagentWorkerBootstrap({ userDataDir: ' /tmp/yuna ' })).toEqual({
      userDataDir: '/tmp/yuna',
    });
    expect(readSubagentWorkerBootstrap({ userDataDir: 1 })).toEqual({});
    expect(readSubagentWorkerBootstrap(null)).toEqual({});
  });

  it('主线程侧构造启动参数', () => {
    expect(createSubagentWorkerBootstrap('/tmp/yuna')).toEqual({ userDataDir: '/tmp/yuna' });
    expect(createSubagentWorkerBootstrap('  ')).toEqual({});
  });

  it('写入 YUNA_USER_DATA_DIR，已有显式值时保持调用方优先', () => {
    const env: NodeJS.ProcessEnv = {};
    applySubagentWorkerBootstrap({ userDataDir: '/tmp/yuna' }, env);
    expect(env.YUNA_USER_DATA_DIR).toBe('/tmp/yuna');

    const preset: NodeJS.ProcessEnv = { YUNA_USER_DATA_DIR: '/preset' };
    applySubagentWorkerBootstrap({ userDataDir: '/tmp/yuna' }, preset);
    expect(preset.YUNA_USER_DATA_DIR).toBe('/preset');
  });
});
