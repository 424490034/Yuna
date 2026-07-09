import React, { ReactNode, useCallback } from 'react';
import styled, { CSSProperties } from 'styled-components';
import { confirm } from '../../../../../components/confirm';
import { StyledHeaderWrapper } from './style';
import { useBoardGridWidgetsContext } from '../../../providers/boardGridWidgets';
import { Color } from '../../../../../styles/Color';
import { WidgetType } from '../consts';
import { IconPack } from '../../../../../components/Icon';
import { DeleteFour } from '@icon-park/react';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';

type WidgetWrapperProps = {
  title: ReactNode;
  children: ReactNode;
  type: WidgetType;
  action?: ReactNode;
  style?: CSSProperties;
  className?: string;
};

export const WidgetWrapper = ({
  title,
  children,
  action,
  type,
  style,
  className,
}: WidgetWrapperProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  const { boardGridWidgets, setBoardGridWidgets, isOperate } =
    useBoardGridWidgetsContext();

  const handleRemoveWidget = useCallback(() => {
    confirm({
      title: '是否确认删除部件？',
      okText: '确认删除',
      maskClosable: true,
      containerId,
      onOk: () => {
        setBoardGridWidgets(
          boardGridWidgets.filter((gridWidget) => gridWidget.type !== type)
        );
      },
    });
  }, [containerId, setBoardGridWidgets, boardGridWidgets, type]);

  return (
    <Wrapper className={className} style={style}>
      <StyledHeaderWrapper>
        <Title>{title}</Title>
        <ActionWrapper>
          <Action>{action}</Action>
          {isOperate && (
            <StyledIconWrapper
              className="boardDelete"
              onClick={() => handleRemoveWidget()}
              onMouseDown={(e) => {
                e.stopPropagation();
              }}
            >
              <IconPack Comp={DeleteFour} />
            </StyledIconWrapper>
          )}
        </ActionWrapper>
      </StyledHeaderWrapper>
      <Content>{children}</Content>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
`;

const Title = styled.div``;

const ActionWrapper = styled.div`
  display: flex;
  align-items: center;
`;

const Action = styled.div``;

const Content = styled.div`
  flex: 1;
  overflow-y: auto;
`;

const StyledIconWrapper = styled.span`
  visibility: hidden;
  display: inline-block;
  width: 20px;
  height: 20px;
  text-align: center;
  line-height: 15px;
  z-index: 5;
  transition: all 0.5s;

  &:hover {
    transition: all 0.5s;
    color: ${Color.ActionsColor};
    background-color: ${Color.BackgroundBlue};
  }
`;
