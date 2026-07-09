import { renderHook } from '@testing-library/react';
import { useElectronStoreValue } from '../useElectronStoreValue';
import { StorageKey } from '../../consts/storage';

jest.mock('../../providers/store', () => ({
  useElectronStoreContext: () => ({
    getStore: () => 'testValue',
  }),
}));

it('期望electron正常返回mock参数,当执行该hook时', () => {
  const { result } = renderHook(() => useElectronStoreValue(StorageKey.Token));

  const [value] = result.current;

  expect(value).toBe('testValue');
});
