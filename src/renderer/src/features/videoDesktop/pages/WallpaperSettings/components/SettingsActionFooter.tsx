import React from 'react';
import { ActionFooter, FooterButton } from './Styles';

// info 底部操作栏组件 Props
type SettingsActionFooterProps = {
  // info 是否正在重建
  rebuilding: boolean;
  // info 保存配置回调
  onSave: () => void;
  // info 应用配置回调
  onApply: () => void;
};

// info 底部操作栏组件
export const SettingsActionFooter: React.FC<SettingsActionFooterProps> = ({
  rebuilding,
  onSave,
  onApply,
}) => {
  return (
    <ActionFooter>
      <FooterButton type="default" onClick={onSave}>
        保存配置
      </FooterButton>
      <FooterButton
        type="primary"
        loading={rebuilding}
        disabled={rebuilding}
        onClick={onApply}
      >
        {rebuilding ? '重建中...' : '应用配置（重建窗口）'}
      </FooterButton>
    </ActionFooter>
  );
};
