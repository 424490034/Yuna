import { act, renderHook } from '@testing-library/react';
import {
  hasDraftContent,
  useDraftGuard,
} from '../hooks/useDraftGuard';
import type { DraftForm } from '../hooks/useDraftGuard';

/** 构造最小表单 */
const createForm = (values: Partial<DraftForm> = {}): DraftForm => ({
  getFieldsValue: () => ({}),
  isFieldsTouched: () => false,
  ...values,
});

describe('hasDraftContent', () => {
  it('检测输入内容', () => {
    expect(hasDraftContent({ urls: 'https://a/f' }, 0)).toBe(true);
    expect(hasDraftContent({ urls: '  ' }, 0)).toBe(false);
  });

  it('检测种子条目并忽略默认目录', () => {
    expect(hasDraftContent({ dir: 'C:/downloads' }, 0)).toBe(false);
    expect(hasDraftContent({}, 1)).toBe(true);
  });
});

describe('useDraftGuard', () => {
  it('存在草稿时先确认再关闭', () => {
    const onClose = jest.fn();
    const { result } = renderHook(() =>
      useDraftGuard({
        form: createForm({
          getFieldsValue: () => ({ urls: 'https://a/f' }),
        }),
        torrentCount: 0,
        submitting: false,
        onClose,
      }),
    );

    act(() => result.current.requestClose());

    expect(result.current.discardOpen).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('确认放弃后关闭', () => {
    const onClose = jest.fn();
    const { result } = renderHook(() =>
      useDraftGuard({
        form: createForm({
          isFieldsTouched: () => true,
        }),
        torrentCount: 0,
        submitting: false,
        onClose,
      }),
    );

    act(() => result.current.requestClose());
    act(() => result.current.confirmDiscard());

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(result.current.discardOpen).toBe(false);
  });

  it('取消放弃时保留草稿', () => {
    const onClose = jest.fn();
    const { result } = renderHook(() =>
      useDraftGuard({
        form: createForm({
          getFieldsValue: () => ({ urls: 'https://a/f' }),
        }),
        torrentCount: 0,
        submitting: false,
        onClose,
      }),
    );

    act(() => result.current.requestClose());
    act(() => result.current.cancelDiscard());

    expect(onClose).not.toHaveBeenCalled();
    expect(result.current.discardOpen).toBe(false);
  });

  it('提交中禁止关闭', () => {
    const onClose = jest.fn();
    const { result } = renderHook(() =>
      useDraftGuard({
        form: createForm({
          getFieldsValue: () => ({ urls: 'https://a/f' }),
        }),
        torrentCount: 0,
        submitting: true,
        onClose,
      }),
    );

    act(() => result.current.requestClose());

    expect(onClose).not.toHaveBeenCalled();
    expect(result.current.discardOpen).toBe(false);
  });

  it('没有草稿时直接关闭', () => {
    const onClose = jest.fn();
    const { result } = renderHook(() =>
      useDraftGuard({
        form: createForm(),
        torrentCount: 0,
        submitting: false,
        onClose,
      }),
    );

    act(() => result.current.requestClose());

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(result.current.discardOpen).toBe(false);
  });
});
