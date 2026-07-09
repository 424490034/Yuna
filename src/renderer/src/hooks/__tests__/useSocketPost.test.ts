import { renderHook } from '@testing-library/react';
import { useSocketPost } from '../useSocketPost';
import { NodeIPCServerUrl } from '../../consts/request';

const sendMock = jest.fn();

const subscribeMock = jest.fn();

jest.mock('../../providers/socket', () => ({
  useSocketContext: () => ({ send: sendMock, subscribe: subscribeMock }),
}));

it('期望模拟socket函数正常执行,当进行socket调用时', () => {
  const { result } = renderHook(() =>
    useSocketPost({
      auto: true,
      url: NodeIPCServerUrl.ComputerBasicsConfig,
    })
  );

  const [{ loading }] = result.current;

  expect(loading).toBe(true);
});
