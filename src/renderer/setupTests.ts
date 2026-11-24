// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom';
import { mockMatchMedia } from './src/tests/matchMedia.mock';
import { closeTestMessageChannels } from '../../tests/support/jestCleanup';

/* axios-hooks mock（仅 jsdom 环境有意义，但 jest.mock 注册本身不报错） */
jest.mock('axios-hooks', () => ({
  __esModule: true,
  /* info useAxios 真实返回三元组 [响应, 触发器, 取消器]，缺失第三项会让取消路径崩在 effect 清理中 */
  default: () => [{}, jest.fn(() => Promise.resolve({})), jest.fn()],
  /* info configure 用于 setupAxios 顶层注册，mock 为空函数避免测试环境报错 */
  configure: jest.fn(),
}));

/* jsdom 不提供 ResizeObserver，虚拟列表等组件渲染时需要其 API */
class ResizeObserverMock {
  observe(): void {}

  unobserve(): void {}

  disconnect(): void {}
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
}

/* 仅在 jsdom 环境下执行 matchMedia polyfill（主进程 node 环境无 window） */
beforeEach(() => {
  if (typeof window !== 'undefined') {
    mockMatchMedia();
  }
});

/* 每个测试文件结束后关闭 polyfill 消息通道，避免 react-dom/server 模块级通道悬挂 */
afterAll(() => {
  closeTestMessageChannels();
});
