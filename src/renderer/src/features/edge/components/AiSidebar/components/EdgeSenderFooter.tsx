// info [P4 待删除] 当前无引用：Edge 侧栏已切换 yuna 面板，元素选择/截图入口保留至 P4 清理
import { useCallback, useMemo, type JSX } from 'react';
import { Button, message, Tooltip } from 'antd';
import { SelectOutlined, CameraOutlined } from '@ant-design/icons';
import { IconStyle } from '../styles';
import { Color } from '../../../../../styles/Color';

// info EdgeSenderFooter Props（仅保留 Edge 特有元素，模型选择移入共享 Inputbar）
export interface EdgeSenderFooterProps {
  // info 元素选择模式
  selectionMode: 'idle' | 'selecting' | 'selected';
  // info 元素选择是否可用
  isElementSelectionSupported: boolean;
  // info 进入元素选择模式
  onStartElementSelection: () => void;
  // info 取消元素选择
  onCancelElementSelection: () => void;
  // info 手动截图回调
  onManualScreenshot?: () => void;
}

// info 元素选择按钮暗色样式
const elementBtnStyle: React.CSSProperties = {
  ...IconStyle,
  color: Color.EdgeWhiteAlpha55,
};

// info Edge 专用 Sender 前缀（元素选择按钮，模型选择由共享 Inputbar 统一处理）
export function EdgeSenderFooter(props: EdgeSenderFooterProps): JSX.Element {
  const {
    selectionMode,
    isElementSelectionSupported,
    onStartElementSelection,
    onCancelElementSelection,
    onManualScreenshot,
  } = props;

  // info 元素选择中状态
  const isElementSelecting = selectionMode === 'selecting';

  // info 元素选择按钮点击回调
  const handleElementSelect = useCallback(() => {
    if (!isElementSelectionSupported) {
      message.warning('内部页面不支持元素选择');
      return;
    }

    if (selectionMode === 'selecting') {
      onCancelElementSelection();
      message.info('已取消元素选择');
    } else {
      onStartElementSelection();
      message.info('请在页面中点击要分析的元素');
    }
  }, [isElementSelectionSupported, selectionMode, onStartElementSelection, onCancelElementSelection]);

  // info 元素选择按钮标题
  const elementButtonTitle = useMemo(() => {
    if (!isElementSelectionSupported) {
      return '内部页面不支持元素选择';
    }

    return isElementSelecting ? '取消选择' : '选择页面元素';
  }, [isElementSelecting, isElementSelectionSupported]);

  // info 手动截图按钮点击
  const handleScreenshot = useCallback(() => {
    if (!onManualScreenshot) {
      message.warning('截图功能暂不可用');
      return;
    }
    onManualScreenshot();
  }, [onManualScreenshot]);

  return (
    <>
      <Button
        type={isElementSelecting ? 'primary' : 'text'}
        danger={isElementSelecting}
        disabled={!isElementSelectionSupported}
        style={isElementSelecting ? IconStyle : elementBtnStyle}
        icon={<SelectOutlined />}
        onClick={handleElementSelect}
        title={elementButtonTitle}
      />
      <Tooltip title="截图当前页面">
        <Button
          type="text"
          style={elementBtnStyle}
          icon={<CameraOutlined />}
          onClick={handleScreenshot}
          title="截图当前页面"
        />
      </Tooltip>
    </>
  );
}
