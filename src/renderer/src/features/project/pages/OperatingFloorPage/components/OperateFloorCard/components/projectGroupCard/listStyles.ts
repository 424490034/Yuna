// info 项目集列表页样式（页面布局 + 标题区，对齐 ProjectListCard 结构）
import styled from 'styled-components';
import { WhiteColor } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';

// info 页面整体布局（左网格 + 右面板，对齐截图 Dropbox 式分栏）
export const PageLayout = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
`;

// info 左侧网格区（flex:1 自适应）
export const LeftArea = styled.div`
  flex: 1;
  min-width: 0;
  overflow: auto;
`;

// info 右侧面板（400px 固定，滑入滑出过渡）
export const SidePanel = styled.div<{ $visible: boolean }>`
  width: 400px;
  flex-shrink: 0;
  background: ${WhiteColor.White};
  border-left: 1px solid ${WhiteColor.BorderColorTwo};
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
  color: ${WhiteColor.TextSecondary};

  // info 关闭图标可点击
  .action-item {
    cursor: pointer;

    &:hover {
      color: ${WhiteColor.Primary};
    }
  }
`;

// info 页面容器
export const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: 24px;
  position: relative;
`;

// info 标题行容器
export const TitleWrapper = styled.div`
  height: 30px;
  margin-bottom: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

// info 页面标题
export const Title = styled.div`
  font-size: ${FontSize.XXLarge};
  font-weight: bold;
  color: ${WhiteColor.TextColor};
`;

// info 标题行操作区
export const TitleAction = styled.div`
  font-size: ${FontSize.XLarge};
  display: flex;
  align-items: center;
  gap: 10px;
  color: ${WhiteColor.TextSecondary};

  // info 操作图标可点击
  & .action {
    cursor: pointer;
  }
`;
