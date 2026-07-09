import React, { ReactNode } from 'react';
import { Modal, ModalFuncProps } from 'antd';
import styled, { CSSProperties } from 'styled-components';
import { FontWeight } from '../../styles/FontWeight';
import { FontSize } from '../../styles/FontSize';
import { Color } from '../../styles/Color';

const { confirm: antdConfirm } = Modal;

export const confirmClassName = 'custom-confirm-class';

const initButtonStyle = {
  marginTop: 16,
  minWidth: 92,
  height: 36,
  borderRadius: '4px',
  lineHeight: '16px',
  fontSize: FontSize.Medium,
  fontWeight: FontWeight.Regular,
};

export type ShowConfirmProps = ModalFuncProps & {
  title: string | ReactNode;
  icon?: ReactNode;
  content?: string | ReactNode;
  onOk?: () => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
  okText?: string;
  okType?: ModalFuncProps['okType'];
  cancelText?: string;
  okButtonStyle?: CSSProperties;
  cancelButtonStyle?: CSSProperties;
  containerId?: string;
};

export const confirm = ({
  title,
  icon,
  content,
  okType = 'default',
  okButtonStyle = {},
  cancelButtonStyle = {},
  containerId,
  ...rest
}: ShowConfirmProps) => {
  antdConfirm({
    centered: true,
    ...rest,
    title: <TitleStyle>{title}</TitleStyle>,
    icon,
    content,
    okType,
    className: confirmClassName,
    zIndex: 1100,
    getContainer: () =>
      containerId
        ? (document.querySelector(`#${containerId}`) as HTMLElement)
        : document.body,
    cancelButtonProps: {
      style: {
        ...initButtonStyle,
        color: '#747C92',
        background: '#F7F8FD',
        border: 'none',

        marginLeft: 24,
        ...cancelButtonStyle,
      },
    },
    okButtonProps: {
      style: {
        ...initButtonStyle,
        background: okType === 'danger' ? Color.Error : '#2c68ff',
        color: '#ffffff',
        border: 'none',
        ...okButtonStyle,
      },
    },
  });
};

const TitleStyle = styled.div`
  font-weight: ${FontWeight.Regular};
  font-size: ${FontSize.Large};
  line-height: 16px;

  color: #232630;
  text-align: left;
`;
