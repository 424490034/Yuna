import styled from 'styled-components';
import { Button } from 'antd';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

// info 页面容器
export const Wrapper = styled.div`
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 16px 24px 80px;
  background: ${VideoDesktopColor.background};
`;

// info 加载中容器
export const LoadingWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 200px;
`;

// info 配置组容器
export const ConfigGroup = styled.div`
  margin-bottom: 20px;
  padding: 20px;
  border: 1px solid ${VideoDesktopColor.LocalBorder};
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.03);
`;

// info 配置组标题
export const GroupTitle = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  color: ${VideoDesktopColor.TitleColor};
`;

// info 配置组分隔线
export const GroupDivider = styled.div`
  width: 100%;
  height: 1px;
  margin: 12px 0 16px;
  background: ${VideoDesktopColor.ActionBorder};
`;

// info 配置项行
export const ConfigItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;

  &:last-child {
    margin-bottom: 0;
  }
`;

// info 配置项标签
export const ConfigLabel = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
  color: ${VideoDesktopColor.TitleColor};
  min-width: 120px;
`;

// info 配置项控件容器
export const ConfigControl = styled.div`
  flex: 1;
  display: flex;
  justify-content: flex-end;
`;

// info 配置项提示
export const ConfigHint = styled.div`
  font-size: ${FontSize.Small};
  color: rgba(255, 255, 255, 0.5);
  margin-bottom: 16px;
  padding-left: 4px;
`;

// info 快捷键行控件容器
export const ShortcutControl = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px;
`;

// info 快捷键名称列
export const ShortcutName = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 120px;

  .name {
    font-size: ${FontSize.Medium};
    font-weight: ${FontWeight.Regular};
    color: ${VideoDesktopColor.TitleColor};
  }

  .desc {
    font-size: ${FontSize.Small};
    color: rgba(255, 255, 255, 0.5);
  }
`;

// info 快捷键错误提示容器
export const ShortcutErrorWrapper = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${FontSize.XLarge};
`;

// info 滑块容器
export const SliderWrapper = styled.div`
  display: flex;
  align-items: center;
  min-width: 300px;
  height: 32px;
  gap: 12px;
`;

// info 滑块数值
export const SliderValue = styled.span`
  font-size: ${FontSize.Small};
  color: ${VideoDesktopColor.TitleColor};
  min-width: 50px;
  text-align: right;
`;

// info Win10 兼容性提示容器
export const WinVersionAlert = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 20px;
  padding: 16px 20px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.03);
`;

// info 提示图标
export const AlertIcon = styled.span`
  font-size: 18px;
  line-height: 1;
`;

// info 提示文字
export const AlertText = styled.div`
  font-size: ${FontSize.Small};
  color: rgba(255, 255, 255, 0.5);
  line-height: 1.6;
`;

// info 诊断内容容器
export const DiagnosticContent = styled.div`
  padding-top: 8px;
`;

// info 诊断行
export const DiagnosticRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
`;

// info 诊断标签
export const DiagnosticLabel = styled.div`
  font-size: ${FontSize.Small};
  color: rgba(255, 255, 255, 0.6);
  min-width: 80px;
`;

// info 诊断值
export const DiagnosticValue = styled.div`
  flex: 1;
  font-size: ${FontSize.Small};
  color: ${VideoDesktopColor.TitleColor};
  opacity: 0.8;
`;

// info 诊断按钮
export const DiagnosticButton = styled(Button)`
  font-size: ${FontSize.Small} !important;
  border-color: ${VideoDesktopColor.LocalBorder} !important;
  color: ${VideoDesktopColor.TitleColor} !important;
  background: transparent !important;

  &:hover {
    border-color: rgba(78, 155, 195, 0.6) !important;
  }
`;

// info 诊断操作区
export const DiagnosticActions = styled.div`
  display: flex;
  gap: 12px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid ${VideoDesktopColor.ActionBorder};
`;

// info 操作按钮
export const ActionButton = styled(Button)`
  font-size: ${FontSize.Small} !important;
  border-color: ${VideoDesktopColor.LocalBorder} !important;
  color: ${VideoDesktopColor.TitleColor} !important;
  background: transparent !important;

  &:hover {
    border-color: rgba(78, 155, 195, 0.6) !important;
  }
`;

// info 底部操作栏
export const ActionFooter = styled.div`
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding: 12px 24px;
  background: ${VideoDesktopColor.background};
  border-top: 1px solid ${VideoDesktopColor.ActionBorder};
`;

// info 底部按钮
export const FooterButton = styled(Button)`
  min-width: 120px;
  font-size: ${FontSize.Medium} !important;

  &[type='primary'] {
    background: linear-gradient(90deg, #009cff 1%, #00faff 97%) !important;
    border: none !important;
    color: #fff !important;
  }

  &[type='default'] {
    border-color: ${VideoDesktopColor.LocalBorder} !important;
    color: ${VideoDesktopColor.TitleColor} !important;
    background: transparent !important;

    &:hover {
      border-color: rgba(78, 155, 195, 0.6) !important;
    }
  }
`;
