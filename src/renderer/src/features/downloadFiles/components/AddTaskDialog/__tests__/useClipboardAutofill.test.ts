import { act, renderHook, waitFor } from '@testing-library/react';
import {
  CLIPBOARD_AUTOFILL_STORAGE_KEY,
  writeClipboardAutofillSetting,
} from '../clipboard';
import { useClipboardAutofill } from '../hooks/useClipboardAutofill';
import type { UseClipboardAutofillParams } from '../hooks/useClipboardAutofill';

/** 构造最小表单 */
const createForm = (initial = '') => {
  const state = { urls: initial };
  const form: UseClipboardAutofillParams['form'] = {
    getFieldValue: (name) => (name === 'urls' ? state.urls : undefined),
    setFieldsValue: (patch) => {
      if (patch.urls !== undefined) {
        state.urls = patch.urls;
      }
    },
  };
  return { form, state };
};

/** 设置剪贴板内容 */
const mockClipboard = (readText: jest.Mock): void => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { readText },
  });
};

describe('useClipboardAutofill', () => {
  afterEach(() => {
    window.localStorage.removeItem(CLIPBOARD_AUTOFILL_STORAGE_KEY);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
  });

  it('所有行有效时填充链接', async () => {
    const readText = jest
      .fn()
      .mockResolvedValue('https://a/f\nhttps://b/f');
    mockClipboard(readText);
    const { form, state } = createForm();

    renderHook(() =>
      useClipboardAutofill({ open: true, blocked: false, form }),
    );

    await waitFor(() =>
      expect(state.urls).toBe('https://a/f\nhttps://b/f'),
    );
  });

  it('存在无效行时不填充', async () => {
    const readText = jest
      .fn()
      .mockResolvedValue('https://a/f\nnot a link');
    mockClipboard(readText);
    const { form, state } = createForm();

    renderHook(() =>
      useClipboardAutofill({ open: true, blocked: false, form }),
    );

    await waitFor(() => expect(readText).toHaveBeenCalled());
    expect(state.urls).toBe('');
  });

  it('关闭开关后不读取剪贴板', async () => {
    writeClipboardAutofillSetting(false);
    const readText = jest.fn().mockResolvedValue('https://a/f');
    mockClipboard(readText);
    const { form, state } = createForm();

    renderHook(() =>
      useClipboardAutofill({ open: true, blocked: false, form }),
    );

    await Promise.resolve();
    expect(readText).not.toHaveBeenCalled();
    expect(state.urls).toBe('');
  });

  it('不覆盖已有草稿', async () => {
    const readText = jest.fn().mockResolvedValue('https://clip/f');
    mockClipboard(readText);
    const { form, state } = createForm('https://kept/f');

    renderHook(() =>
      useClipboardAutofill({ open: true, blocked: false, form }),
    );

    await Promise.resolve();
    expect(readText).not.toHaveBeenCalled();
    expect(state.urls).toBe('https://kept/f');
  });

  it('打开开关后立即尝试填充', async () => {
    writeClipboardAutofillSetting(false);
    const readText = jest.fn().mockResolvedValue('https://a/f');
    mockClipboard(readText);
    const { form, state } = createForm();

    const { result } = renderHook(() =>
      useClipboardAutofill({ open: true, blocked: false, form }),
    );

    await act(async () => {
      result.current.setAutoFill(true);
    });

    await waitFor(() => expect(state.urls).toBe('https://a/f'));
  });
});
