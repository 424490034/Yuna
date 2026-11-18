// info 电脑操作动作分档策略测试：只读放行 / 执行需审批的分档边界
// info 覆盖：审批分档（capabilities/只读链/read_only run）、入参事实判定、调用超时与错误转译

import { IdeToolRpcError } from '../clientTypes';
import {
  isReadOnlyComputerAction,
  isReadOnlyComputerChain,
  isReadOnlyComputerRunRequest,
  resolveCapabilityRpcTimeoutMs,
  toCapabilityToolErrorPayload,
} from '../computerActionPolicy';

describe('isReadOnlyComputerAction', () => {
  it('能力探测判定为只读', () => {
    expect(isReadOnlyComputerAction({ action: 'capabilities' })).toBe(true);
  });

  it('关闭会话判定为只读（止损动作免审批）', () => {
    expect(isReadOnlyComputerAction({ action: 'close' })).toBe(true);
  });

  it('未知动作按执行类处理', () => {
    expect(isReadOnlyComputerAction({ action: 'mystery' })).toBe(false);
    expect(isReadOnlyComputerAction(undefined)).toBe(false);
    expect(isReadOnlyComputerAction(null)).toBe(false);
    expect(isReadOnlyComputerAction([{ action: 'capabilities' }])).toBe(false);
  });

  it('只读方法链放行（截屏 / 枚举 / 无障碍）', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'screenshot', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'windows', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'ax', args: [] }],
      }),
    ).toBe(true);
  });

  it('桌面根 display 解析与 zoom 放行', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: ['active'] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'zoom', args: [{ x: 0, y: 0, width: 10, height: 10 }] }],
      }),
    ).toBe(true);
  });

  it('输入类方法链需审批', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'click', args: [10, 20] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'type', args: ['hi'] }],
      }),
    ).toBe(false);
  });

  it('剪贴板写入需审批、读取放行', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'clipboard.write', args: ['x'] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'clipboard.read', args: [] }],
      }),
    ).toBe(true);
  });

  it('display 句柄：截取/放大放行，输入类需审批', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: [0] }, { method: 'screenshot', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: [0] }, { method: 'zoom', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: [0] }, { method: 'click', args: [10, 20] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: [0] }, { method: 'type', args: ['hi'] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: [0] }, { method: 'holdKeys', args: [['shift'], { duration: 10 }] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: [0] }, { method: 'holdMouse', args: [10, 20, { duration: 10 }] }],
      }),
    ).toBe(false);
  });

  it('window 句柄：observe/zoom 放行', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'observe', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'zoom', args: [] }],
      }),
    ).toBe(true);
  });

  it('display 未知方法按执行类兜底', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'display', args: [0] }, { method: 'mystery', args: [] }],
      }),
    ).toBe(false);
  });

  it('应用枚举与控制态读取放行，启动/接管输入需审批', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'apps.list', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'control.state', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'apps.open', args: ['com.apple.Safari'] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'control.acquire', args: [{ reason: 'test' }] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'holdKeys', args: [['shift'], { duration: 10 }] }],
      }),
    ).toBe(false);
  });

  it('window 句柄菜单与按键保持需审批', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'menu.items', args: [] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'holdMouse', args: [1, 2, { duration: 10 }] }],
      }),
    ).toBe(false);
  });

  it('元素句柄输入与文本选择需审批', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'ref', args: ['e5'] }, { method: 'selectText', args: ['hello'] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'ref', args: ['e5'] }, { method: 'doubleClick', args: [] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'ref', args: ['e5'] }, { method: 'type', args: ['hi'] }],
      }),
    ).toBe(false);
  });

  it('run 携带 read_only:true 时按只读档处理（控制器只读快照约束）', () => {
    expect(isReadOnlyComputerAction({ action: 'run', read_only: true })).toBe(true);
    expect(isReadOnlyComputerAction({ action: 'run' })).toBe(false);
    expect(isReadOnlyComputerAction({ action: 'run', read_only: false })).toBe(false);
  });
});

describe('isReadOnlyComputerRunRequest', () => {
  it('run 且显式只读标记为真时判定为只读入参', () => {
    expect(isReadOnlyComputerRunRequest({ action: 'run', read_only: true })).toBe(true);
  });

  it('缺省只读标记、非布尔标记与非 run 动作均判定为非只读入参', () => {
    expect(isReadOnlyComputerRunRequest({ action: 'run' })).toBe(false);
    expect(isReadOnlyComputerRunRequest({ action: 'run', read_only: 'true' })).toBe(false);
    expect(isReadOnlyComputerRunRequest({ action: 'call', read_only: true })).toBe(false);
    expect(isReadOnlyComputerRunRequest(undefined)).toBe(false);
    expect(isReadOnlyComputerRunRequest(null)).toBe(false);
    expect(isReadOnlyComputerRunRequest([{ action: 'run', read_only: true }])).toBe(false);
  });
});

describe('resolveCapabilityRpcTimeoutMs', () => {
  it('缺省按 120s 预算加 10s 余量', () => {
    expect(resolveCapabilityRpcTimeoutMs({ action: 'run' })).toBe(130_000);
    expect(resolveCapabilityRpcTimeoutMs(undefined)).toBe(130_000);
  });

  it('按入参 timeout 秒数换算并留余量', () => {
    expect(resolveCapabilityRpcTimeoutMs({ action: 'run', timeout: 30 })).toBe(40_000);
    expect(resolveCapabilityRpcTimeoutMs({ action: 'run', timeout: 300 })).toBe(310_000);
  });

  it('超上限的 timeout 按 300s 封顶', () => {
    expect(resolveCapabilityRpcTimeoutMs({ action: 'run', timeout: 600 })).toBe(310_000);
  });

  it('非法 timeout 回落到缺省预算', () => {
    expect(resolveCapabilityRpcTimeoutMs({ action: 'run', timeout: 0 })).toBe(130_000);
    expect(resolveCapabilityRpcTimeoutMs({ action: 'run', timeout: -5 })).toBe(130_000);
    expect(resolveCapabilityRpcTimeoutMs({ action: 'run', timeout: 'abc' })).toBe(130_000);
  });
});

describe('toCapabilityToolErrorPayload', () => {
  it('工具级失败转译为带 isError 的结果载荷', () => {
    const payload = toCapabilityToolErrorPayload(
      new IdeToolRpcError('TOOL_ERROR', '脚本执行失败', false),
    );
    expect(payload).toEqual({
      isError: true,
      content: [{ type: 'text', text: '脚本执行失败' }],
    });
  });

  it('其余错误码不转译（交由调用方保持上抛语义）', () => {
    expect(toCapabilityToolErrorPayload(new IdeToolRpcError('TIMEOUT', '超时', true))).toBeNull();
    expect(toCapabilityToolErrorPayload(new IdeToolRpcError('CRASHED', '崩溃', true))).toBeNull();
    expect(toCapabilityToolErrorPayload(new IdeToolRpcError('CANCELLED', '中止', false))).toBeNull();
  });

  it('非 RPC 错误不转译', () => {
    expect(toCapabilityToolErrorPayload(new Error('boom'))).toBeNull();
    expect(toCapabilityToolErrorPayload(undefined)).toBeNull();
  });
});

describe('isReadOnlyComputerChain', () => {
  it('空链与越界链按执行类处理', () => {
    expect(isReadOnlyComputerChain([])).toBe(false);
    expect(
      isReadOnlyComputerChain([
        { method: 'window', args: [1] },
        { method: 'ax', args: [] },
        { method: 'value', args: [] },
      ]),
    ).toBe(false);
  });

  it('未知方法按执行类处理', () => {
    expect(isReadOnlyComputerChain([{ method: 'mystery', args: [] }])).toBe(false);
    expect(isReadOnlyComputerChain([{ args: [] }])).toBe(false);
    expect(isReadOnlyComputerChain(['screenshot'])).toBe(false);
  });

  it('非句柄根方法不支持句柄跳转', () => {
    expect(
      isReadOnlyComputerChain([
        { method: 'screenshot', args: [] },
        { method: 'ax', args: [] },
      ]),
    ).toBe(false);
  });

  it('句柄方法未知时按执行类处理', () => {
    expect(
      isReadOnlyComputerChain([
        { method: 'window', args: [1] },
        { method: 'mystery', args: [] },
      ]),
    ).toBe(false);
  });
});
