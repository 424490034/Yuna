import React, { ReactNode } from 'react';
import { Drawer as AntDrawer, DrawerProps as AntDrawerProps } from 'antd';
import { Close } from '@icon-park/react';
import styled from 'styled-components';
import { FontWeight } from '../styles/FontWeight';
import { FontSize } from '../styles/FontSize';
import { IconPack } from './Icon';
import { useWindowWrapperConfigContext } from '../providers/windowWrapperConfig';

// info Drawer 扩展属性（支持外部传入主题相关颜色，缺省回退原有值）
interface DrawerProps extends AntDrawerProps {
  // info 标题
  title?: ReactNode;
  // info 关闭回调
  onClose: () => void;
  // info 是否隐藏关闭图标
  isClose?: boolean;
  // info 标题文字颜色（供暗色主题等场景外部覆盖）
  titleColor?: string;
  // info 正文选区背景色（供暗色主题等场景外部覆盖）
  selectionBg?: string;
}

export const Drawer = ({
  title,
  onClose,
  isClose = false,
  titleColor,
  selectionBg,
  ...rest
}: DrawerProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <StyledDrawer
      closeIcon={null}
      closable={false}
      $selectionBg={selectionBg}
      getContainer={() =>
        containerId
          ? (document.querySelector(`#${containerId}`) as HTMLElement)
          : document.body
      }
      title={
        title && (
          <HeadingWrapper>
            <TitleWrapper>
              <Title $color={titleColor}>{title}</Title>
            </TitleWrapper>
            {!isClose && (
              <IconPack
                Comp={Close}
                size={20}
                onClick={onClose}
                style={{ cursor: 'pointer' }}
              />
            )}
          </HeadingWrapper>
        )
      }
      onClose={onClose}
      {...rest}
    />
  );
};

const StyledDrawer = styled(AntDrawer)<{ $selectionBg?: string }>`
  .ant-drawer-body {
    user-select: text;

    & *::selection {
      background: ${({ $selectionBg }) => $selectionBg || '#0074ff'};
      color: #fff;
    }
  }

  .ant-drawer-header {
    user-select: text;
  }
`;

// info 标题文字（颜色可由外部覆盖）
const Title = styled.span<{ $color?: string }>`
  font-weight: ${FontWeight.Medium};
  font-size: ${FontSize.XXLarge};
  line-height: 16px;

  color: ${({ $color }) => $color || '#232630'};
`;

const TitleWrapper = styled.div`
  flex: 1;
  display: flex;
  justify-content: flex-start;
  align-items: center;
`;

const HeadingWrapper = styled.div`
  display: flex;
  align-items: center;
`;
