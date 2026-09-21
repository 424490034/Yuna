/**
 * DLNA 管理器启动去阻塞回归测试
 *
 * 背景：Windows 上 os.networkInterfaces()（底层 GetAdaptersAddresses）与
 * default-gateway 同步探测可能长时间阻塞主线程。顶层单例在模块求值期同步
 * 调用会卡死应用启动（CDP/窗口全部延迟），故约定：构造阶段零网络探测，
 * 探测延迟到宏任务执行。
 */

// info 模拟网卡枚举：lo 内部地址 + eth0 局域网地址（含子网掩码供网关探测用）
jest.mock('os', () => ({
  ...jest.requireActual('os'),
  networkInterfaces: jest.fn(() => ({
    lo: [
      {
        address: '127.0.0.1',
        family: 'IPv4',
        internal: true,
        netmask: '255.0.0.0',
      },
    ],
    eth0: [
      {
        address: '192.168.1.23',
        family: 'IPv4',
        internal: false,
        netmask: '255.255.255.0',
        mac: '00:11:22:33:44:55',
      },
    ],
  })),
}));

// info 模拟默认网关探测（initGateway 内部 require 加载）
jest.mock('default-gateway', () => ({
  v4: {
    sync: jest.fn(() => ({ gateway: '192.168.1.1', interface: 'eth0' })),
  },
}));

// info 屏蔽日志依赖（errorLogger 来自 electron-log 链路）
jest.mock('../../logger', () => ({
  errorLogger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));

import * as os from 'os';
import { dlnaManager } from '../index';

/** 等待宏任务队列排空（探测逻辑在 setTimeout(0) 中执行完毕） */
const flushMacroTask = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/** 读取单例内部 serverIP（探测结果断言用） */
const readServerIP = (): string =>
  (dlnaManager as unknown as { serverIP: string }).serverIP;

describe('DLNA 管理器启动去阻塞', () => {
  it('顶层单例构造阶段不触发网卡枚举（首个用例，断言导入期零调用）', () => {
    expect(dlnaManager).toBeDefined();
    expect(os.networkInterfaces).not.toHaveBeenCalled();
  });

  it('构造后 serverIP 先用 localhost 兜底', () => {
    expect(readServerIP()).toBe('localhost');
  });

  it('宏任务执行后完成探测并选中非内部 IPv4 地址', async () => {
    await flushMacroTask();
    await flushMacroTask();
    expect(os.networkInterfaces).toHaveBeenCalled();
    expect(readServerIP()).toBe('192.168.1.23');
  });
});
