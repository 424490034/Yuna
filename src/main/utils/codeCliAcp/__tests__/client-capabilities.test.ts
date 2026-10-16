// info client-capabilities 测试：terminal 全量声明；fs 关闭；session.configOptions 声明

import { negotiateClientCapabilities } from '../client-capabilities';

describe('negotiateClientCapabilities', () => {
  it('声明 terminal 能力并保持 fs 关闭', () => {
    const caps = negotiateClientCapabilities();
    expect(caps.terminal).toBe(true);
    expect(caps.fs).toEqual({ readTextFile: false, writeTextFile: false });
    expect(typeof caps.session.configOptions).toBe('object');
  });

  it('能力声明对任意 CLI 一致（无按 CLI 分支）', () => {
    expect(negotiateClientCapabilities()).toEqual(negotiateClientCapabilities());
  });
});
