import React, { ReactNode } from 'react';
import { Drawer as AntDrawer, DrawerProps as AntDrawerProps } from 'antd';
import { Close } from '@icon-park/react';
import styled from 'styled-components';
import { FontWeight } from '../styles/FontWeight';
import { FontSize } from '../styles/FontSize';
import { IconPack } from './Icon';
import { useWindowWrapperConfigContext } from '../providers/windowWrapperConfig';

interface DrawerProps extends AntDrawerProps {
  title?: ReactNode;
  onClose: () => void;
  isClose?: boolean;
}

export const Drawer = ({
  title,
  onClose,
  isClose = false,
  ...rest
}: DrawerProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <StyledDrawer
      closeIcon={null}
      closable={false}
      getContainer={() =>
        containerId
          ? (document.querySelector(`#${containerId}`) as HTMLElement)
          : document.body
      }
      title={
        title && (
          <HeadingWrapper>
            <TitleWrapper>
              <Title>{title}</Title>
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

const StyledDrawer = styled(AntDrawer)`
  .ant-drawer-body {
    user-select: text;

    & *::selection {
      background: #0074ff;
      color: #fff;
    }
  }

  .ant-drawer-header {
    user-select: text;
  }
`;

const Title = styled.span`
  font-weight: ${FontWeight.Medium};
  font-size: ${FontSize.XXLarge};
  line-height: 16px;

  color: #232630;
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
