// info 编码 CLI 面板展开体样式（从旧 CodeCliContentPanel 平移；颜色走 codeCliTheme 令牌）
import styled from 'styled-components';
import { Alert, Button, Input } from 'antd';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { codeCliTheme } from './codeCliTheme';

// info 面板滚动容器
export const PanelWrapper = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 28px;
`;

// info 内容最大宽度容器
export const Inner = styled.div`
  display: flex;
  flex-direction: column;
  gap: 24px;
  max-width: 680px;
  margin: 0 auto;
`;

// info 供应商区域
export const ProviderSection = styled.div``;

// info 供应商标题行（标题 + 搜索框）
export const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
`;

// info 供应商标题
export const SectionTitle = styled.h2`
  margin: 0;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${codeCliTheme.textPrimary};
`;

// info 供应商标题行（标题 + 功能提示图标 横向组合）
export const SectionTitleWrap = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 供应商功能提示图标（hover 展示说明 popover）
export const ProviderHintIcon = styled.span`
  display: inline-flex;
  align-items: center;
  font-size: ${FontSize.Medium};
  color: ${codeCliTheme.textSecondary};
  cursor: help;
`;

// info 供应商功能 popover 内容容器（数字排列功能与优缺点说明）
export const ProviderPopover = styled.div`
  max-width: 340px;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
  line-height: 1.7;

  p {
    margin: 0 0 8px;
  }

  ol {
    margin: 0;
    padding-left: 18px;
  }

  ul {
    margin: 2px 0 0;
    padding-left: 16px;
  }
`;

// info 搜索输入框
export const SearchInput = styled(Input)`
  width: 200px;
`;

// info 连接对账不一致警示条（常驻顶部，styled 替代内联样式）
export const ConnectionAlert = styled(Alert)`
  margin-bottom: 16px;
`;

// info provider-less 提示
export const ProviderlessHint = styled.div`
  padding: 16px 20px;
  border-radius: 10px;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
  background: ${codeCliTheme.tintSoft};
`;

// info 添加供应商入口按钮（虚线样式；与列表保持上间距形成分区）
export const AddProviderButton = styled(Button)`
  width: 100%;
  height: 44px;
  margin-top: 16px;
  border-style: dashed;
  border-radius: 12px;
  color: ${codeCliTheme.textSecondary};
`;
