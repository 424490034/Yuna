/** 基线就绪文件解析、目标选择与启动端口测试。 */
import {
  DEFAULT_LAUNCH_PORTS,
  parseReadyInfo,
  pickIdeTarget,
  resolveLaunchPorts,
} from '../runtime';

describe('parseReadyInfo', () => {
  it('读取 servePort 作为 nodeServerPort', () => {
    const info = parseReadyInfo({ pid: 123, cdpPort: 9225, servePort: 18080 });
    expect(info).toEqual({ cdpPort: 9225, pid: 123, nodeServerPort: 18080 });
  });

  it('兼容 nodeServerPort 字段', () => {
    const info = parseReadyInfo({ cdpPort: 9225, nodeServerPort: 18081 });
    expect(info).toEqual({ cdpPort: 9225, nodeServerPort: 18081 });
  });

  it('读取主进程 Inspector 端口', () => {
    const info = parseReadyInfo({ cdpPort: 9225, inspectPort: 9232 });
    expect(info).toEqual({ cdpPort: 9225, inspectPort: 9232 });
  });

  it('缺少 cdpPort 时返回 null', () => {
    expect(parseReadyInfo({ servePort: 18080 })).toBeNull();
    expect(parseReadyInfo(null)).toBeNull();
  });
});

describe('pickIdeTarget', () => {
  it('优先选择 IDE 页面而不是排在前面的其他窗口', () => {
    const target = pickIdeTarget([
      { type: 'page', title: 'Splash', url: 'about:blank', webSocketDebuggerUrl: 'ws://wrong' },
      {
        type: 'page',
        title: 'Yuna IDE',
        url: 'http://127.0.0.1:3012/packages/ide/ide.html',
        webSocketDebuggerUrl: 'ws://ide',
      },
      { type: 'page', title: 'DevTools', url: 'devtools://x', webSocketDebuggerUrl: 'ws://dev' },
    ]);
    expect(target).toBe('ws://ide');
  });

  it('没有 IDE 页面时回退首个普通页面', () => {
    const target = pickIdeTarget([
      { type: 'page', title: 'Other', url: 'about:blank', webSocketDebuggerUrl: 'ws://other' },
    ]);
    expect(target).toBe('ws://other');
  });

  it('非页面目标与非法输入返回空串', () => {
    expect(pickIdeTarget([{ type: 'worker', webSocketDebuggerUrl: 'ws://worker' }])).toBe('');
    expect(pickIdeTarget(null)).toBe('');
  });
});

describe('resolveLaunchPorts', () => {
  it('未设置覆盖变量时返回默认端口', () => {
    expect(resolveLaunchPorts({})).toEqual(DEFAULT_LAUNCH_PORTS);
  });

  it('按环境变量覆盖三组端口', () => {
    expect(
      resolveLaunchPorts({
        OMP_BASELINE_DEV_PORT: '3011',
        OMP_BASELINE_CDP_PORT: '9226',
        OMP_BASELINE_INSPECT_PORT: '9233',
      }),
    ).toEqual({ devPort: 3011, cdpPort: 9226, inspectPort: 9233 });
  });

  it('非法端口回退默认值', () => {
    expect(
      resolveLaunchPorts({
        OMP_BASELINE_DEV_PORT: '0',
        OMP_BASELINE_CDP_PORT: 'abc',
        OMP_BASELINE_INSPECT_PORT: '70000',
      }),
    ).toEqual(DEFAULT_LAUNCH_PORTS);
  });
});
