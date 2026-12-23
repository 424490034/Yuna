/**
 * useAntdStatic.test — antd App 上下文桥 hook 测试
 * 覆盖：在 AntdApp 上下文内能取得 message/modal 静态句柄
 */
import { renderHook } from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { useAntdStatic } from '../../../../../../../../agent-chat/src/components/settings/codeCli/useAntdStatic';

/** 验证 hook 在 AntdApp 上下文内能拿到静态句柄 */
describe('useAntdStatic', () => {
  it('返回 message 与 modal 句柄', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => <App>{children}</App>;
    const { result } = renderHook(() => useAntdStatic(), { wrapper });
    expect(result.current.message).toBeTruthy();
    expect(result.current.modal).toBeTruthy();
  });
});
