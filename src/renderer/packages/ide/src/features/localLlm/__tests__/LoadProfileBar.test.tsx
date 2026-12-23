/**
 * LoadProfileBar 交互测试：保存档位后再次选中同一档位也能恢复参数。
 */
import { fireEvent, render, cleanup, waitFor } from '@testing-library/react';
import { saveLoadProfile } from '../utils/loadProfileStore';
import { LoadProfileBar } from '../components/LoadProfileBar';

// 为弹层提供窗口根容器
function ensureRoot(): HTMLElement {
  document.body.innerHTML = '<div id="root"></div>';
  return document.getElementById('root') as HTMLElement;
}

describe('LoadProfileBar', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('保存档位后再次点选同一档位仍能恢复参数（onSelect 不受 value 未变限制）', async () => {
    ensureRoot();
    saveLoadProfile('m-test', '短文 3K', { contextSize: 3072 });
    const onApply = jest.fn();

    const { container } = render(
      <LoadProfileBar modelId="m-test" form={{ contextSize: 4096 } as never} onApply={onApply} />,
    );
    // antd v6 下拉触发节点是 .ant-select-content
    const trigger = container.querySelector('.ant-select-content') as HTMLElement;
    expect(trigger).toBeTruthy();

    // 第一次选择
    fireEvent.mouseDown(trigger);
    await waitFor(() => {
      expect([...document.querySelectorAll('.ant-select-item-option')].some((o) => o.textContent === '短文 3K')).toBe(true);
    });
    fireEvent.click([...document.querySelectorAll('.ant-select-item-option')].find((o) => o.textContent === '短文 3K') as HTMLElement);
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));

    // 不改选中值再次选择同一档位（模拟用户改了参数后点回当前档位）
    fireEvent.mouseDown(trigger);
    await waitFor(() => {
      expect([...document.querySelectorAll('.ant-select-item-option')].filter((o) => o.getBoundingClientRect().height > 0 || o.textContent === '短文 3K').length).toBeGreaterThan(0);
    });
    fireEvent.click([...document.querySelectorAll('.ant-select-item-option')].find((o) => o.textContent === '短文 3K') as HTMLElement);
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(2));
    expect(onApply.mock.calls[1][0]).toMatchObject({ contextSize: 3072 });
  });
});
