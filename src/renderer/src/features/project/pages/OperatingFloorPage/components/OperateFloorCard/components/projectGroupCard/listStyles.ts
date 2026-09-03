// info 项目集列表页样式（Dropbox 风格：浅蓝页面布局 + 顶栏 + 分区行 + 三态容器 + 空状态卡）
import styled from 'styled-components';
import { Button, Row } from 'antd';
import { Input } from '../../../../../../../../components/Form';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

// info 表单输入组件中的搜索框
const { Search } = Input;

// info 页面整体布局（左内容 + 右面板，Dropbox 浅蓝底）
export const PageLayout = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: ${Color.PageBackgroundBlue};
`;

// info 左侧内容区
export const LeftArea = styled.div`
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 24px;
`;

// info 顶部标题行（标题 + 图标钮组）
export const TopBar = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
`;

// info 页面标题
export const PageTitle = styled.div`
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
`;

// info 顶部操作区（搜索 + 新建 + 刷新）
export const TopActions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

// info 顶部搜索框（固定宽度，无 enterButton）
export const HeaderSearch = styled(Search)`
  width: 180px;
`;

// info 主色图标钮（新建）
export const PrimaryIconButton = styled(Button)`
  background: ${Color.Primary} !important;
  color: ${Color.White} !important;
  border: none !important;
  box-shadow: none !important;

  // info hover 主色半透明
  &:hover {
    background: ${Color.PrimaryAlpha} !important;
  }
`;

// info 白底图标钮（刷新）
export const PlainIconButton = styled(Button)`
  background: ${Color.White} !important;
  color: ${Color.TextSecondary} !important;
  border: 1px solid ${Color.BorderColorTwo} !important;
  box-shadow: none !important;

  // info hover 主色
  &:hover {
    color: ${Color.Primary} !important;
    border-color: ${Color.Primary} !important;
  }
`;

// info 分区行（文件夹 chip + 计数 + 视图切换器）
export const SectionRow = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
`;

// info 分区左区
export const SectionLeft = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 文件夹图标 chip
export const FolderChip = styled.div`
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: ${Color.PrimaryLight};
  color: ${Color.Primary};
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 分区标题（含计数）
export const SectionText = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};

  // info 计数弱化
  .count {
    color: ${Color.TextSecondary};
    font-weight: ${FontWeight.Regular};
    margin-left: 6px;
  }
`;

// info 列表视图容器（行间距）
export const ListWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// info 紧凑视图网格
export const CompactGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
`;

// info 视图切换器容器
export const SwitcherWrapper = styled.div`
  display: flex;
  gap: 4px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 8px;
  padding: 3px;
`;

// info 切换器按钮（active 主色浅底）
export const SwitcherButton = styled.span`
  width: 28px;
  height: 28px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${Color.TextSecondary};
  cursor: pointer;
  transition: all 0.15s ease-out;

  // info hover 主色
  &:hover {
    color: ${Color.Primary};
  }

  // info 激活态主色浅底
  &.active {
    background: ${Color.PrimaryLight};
    color: ${Color.Primary};
  }
`;

// info 网格视图行
export const StyledRow = styled(Row)``;

// info 新建入口卡片（虚线边框，hover 主色）
export const CreateCardWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 140px;
  border: 1px dashed ${Color.BorderColor};
  border-radius: 8px;
  cursor: pointer;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  transition: border-color 0.2s ease-out;

  // info hover 主色
  &:hover {
    border-color: ${Color.TextHoverColor};
    color: ${Color.TextHoverColor};
  }
`;

// info 右侧面板（400px 固定，滑入滑出过渡）
export const SidePanel = styled.div<{ $visible: boolean }>`
  width: 400px;
  flex-shrink: 0;
  background: ${Color.White};
  border-left: 1px solid ${Color.BorderColorTwo};
  padding: 20px;
  overflow: auto;
  transform: translateX(${(props) => (props.$visible ? '0' : '100%')});
  opacity: ${(props) => (props.$visible ? '1' : '0')};
  transition:
    transform 0.25s ease-out,
    opacity 0.25s ease-out;
  visibility: ${(props) => (props.$visible ? 'visible' : 'hidden')};
`;

// info 面板关闭按钮行
export const PanelCloseRow = styled.div`
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
  color: ${Color.TextSecondary};

  // info 关闭图标可点击
  .action-item {
    cursor: pointer;

    &:hover {
      color: ${Color.Primary};
    }
  }
`;

// info 空状态白卡（大圆角 + 柔和阴影，三态共用）
export const EmptyCard = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  margin: 80px auto 0;
  padding: 40px 32px;
  width: 420px;
  max-width: 100%;
  background: ${Color.White};
  border-radius: 16px;
  box-shadow: 0 8px 24px ${Color.CardShadow};
`;

// info 空状态浅蓝圆形图标底
export const EmptyIconWrap = styled.div`
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: ${Color.PrimaryLight};
  color: ${Color.Primary};
  font-size: ${FontSize.XXXXLarge};
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 空状态标题
export const EmptyTitle = styled.div`
  margin-top: 16px;
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 空状态副文案
export const EmptyDesc = styled.div`
  margin-top: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 空状态创建主按钮（antd Button primary 包装）
export const EmptyAction = styled(Button)`
  margin-top: 24px;
  border-radius: 8px;
  box-shadow: none;
`;
