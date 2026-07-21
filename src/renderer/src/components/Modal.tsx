import { Modal as AntModal, ModalProps as AntModalProps } from 'antd';
import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../styles/Color';
import { FontWeight } from '../styles/FontWeight';
import { FontSize } from '../styles/FontSize';
import { useWindowWrapperConfigContext } from '../providers/windowWrapperConfig';

export const Modal = ({ title, footer, ...rest }: AntModalProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const [maxHeight, setMaxHeight] = useState('calc(100vh - 200px)');

  useEffect(() => {
    const updateMaxHeight = () => {
      const container = containerId
        ? (document.querySelector(`#${containerId}`) as HTMLElement | null)
        : document.body;

      if (!container) return;

      const viewHeight =
        container === document.body
          ? window.innerHeight
          : container.clientHeight;

      setMaxHeight(`${Math.max(viewHeight - 240, 160)}px`);
    };

    updateMaxHeight();

    const container = containerId
      ? (document.querySelector(`#${containerId}`) as HTMLElement | null)
      : document.body;

    if (!container) return;

    const observer = new ResizeObserver(updateMaxHeight);
    observer.observe(container);

    return () => observer.disconnect();
  }, [containerId]);

  return (
    <StyledAntModal
      isFooter={!!footer}
      title={
        <TitleWrapper>
          <Title>{title}</Title>
        </TitleWrapper>
      }
      getContainer={() =>
        containerId
          ? (document.querySelector(`#${containerId}`) as HTMLElement)
          : document.body
      }
      footer={footer}
      styles={{
        body: {
          display: 'flex',
          flexFlow: 'column nowrap',
          alignItems: 'center',
        },
      }}
      centered
      {...rest}
    >
      <Body style={{ maxHeight }}>{rest.children}</Body>
    </StyledAntModal>
  );
};

const Body = styled.div`
  width: 100%;
  overflow-y: auto;
`;

const StyledAntModal = styled(AntModal)<{ isFooter?: boolean }>`
  .ant-modal-content {
    border-radius: 8px;
    user-select: text;

    & *::selection {
      background: #0074ff;
      color: #fff;
    }
  }

  .ant-modal-header {
    border-radius: 8px;
    border-bottom: none;
  }

  .ant-modal-body {
    padding: 24px 40px;

    display: flex;
    flex-flow: column nowrap;
    align-items: center;
    user-select: text;

    & *::selection {
      background: #0074ff;
      color: #fff;
    }
  }

  .ant-modal-footer {
    display: flex;
    flex-flow: row nowrap;
    justify-content: center;

    border-top: none;
    padding: ${({ isFooter }) => (isFooter ? '0 40px 24px' : '0')};

    .ant-btn-primary {
      margin: 0 16px;
      padding: 10px 32px;

      line-height: 0;
      color: ${Color.IconColor};
      background-color: ${Color.Primary};
    }

    .ant-btn-default {
      color: ${Color.TextSecondary};
      order: 1;

      margin: 0 16px;
      padding: 10px 32px;
      line-height: 0;

      border: none;
      background-color: ${Color.Background};
    }

    .ant-btn-dangerous {
      order: 0;
      background-color: ${Color.BackgroundRed};
      color: ${Color.TextRed};
      border: none;

      margin: 0 16px;
      padding: 10px 32px;
      line-height: 0;
    }
  }
`;

const Title = styled.span`
  font-weight: ${FontWeight.Bold};
  font-size: ${FontSize.Large};
  line-height: 24px;
  color: hsl(var(--foreground));
  text-align: center;
`;

const TitleWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;
