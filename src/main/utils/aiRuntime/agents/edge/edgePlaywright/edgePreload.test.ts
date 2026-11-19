import { EDGE_PRELOAD_CHANNEL, getEdgePreloadScript } from './edgePreload';

describe('edge preload 键盘策略', () => {
  it('默认放行页面按键：不注册 keydown 拦截，也不上报按键命令', () => {
    const script = getEdgePreloadScript();

    // info 复制/粘贴/剪切/删除等原生编辑键必须由页面直接处理
    expect(script).not.toContain('addEventListener("keydown"');
    expect(script).not.toContain('edge:preload:key-command');
    expect(script).not.toContain('CH.KEY_COMMAND');
    expect(Object.keys(EDGE_PRELOAD_CHANNEL)).not.toContain('KEY_COMMAND');
  });
});
