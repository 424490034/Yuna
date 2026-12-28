// info 窗口缩放热区回归：透明热区不能触发原生视图遮挡检测
import React from 'react';
import { render } from '@testing-library/react';
import { ElectronResizeHandles } from '../ElectronResizeHandles';
import { OVERLAY_HIT_EXCLUDE_CLASS } from '../../utils/overlayDetector';

describe('ElectronResizeHandles', () => {
  it('8 个透明缩放热区全部带命中排除类名', () => {
    const { container } = render(<ElectronResizeHandles />);
    const handles = container.querySelectorAll(`.${OVERLAY_HIT_EXCLUDE_CLASS}`);

    expect(handles.length).toBe(8);
  });
});
