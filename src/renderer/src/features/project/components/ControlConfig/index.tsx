import { Tooltip } from 'antd';
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../../components/Icon';
import { Config } from '@icon-park/react';
import { Color } from '../../../../styles/Color';
import { ControlDrawer } from './ControlDrawer';

type ControlConfigCardProps = {
  onRefreshControl?: () => void;
};

export const ControlConfigCard = ({
  onRefreshControl,
}: ControlConfigCardProps) => {
  const [open, setOpen] = useState(false);

  const handleOpenConfigDrawer = useCallback(() => {
    setOpen(true);
  }, []);

  const handleClose = useCallback(() => {
    setOpen(false);
    onRefreshControl?.();
  }, [onRefreshControl]);

  return (
    <>
      <Tooltip title="项目全局化配置">
        <Wrapper onClick={handleOpenConfigDrawer}>
          <IconPack
            Comp={Config}
            theme="filled"
            size="18"
            color={Color.TextPrimary}
          />
        </Wrapper>
      </Tooltip>
      <ControlDrawer open={open} onClose={handleClose} />
    </>
  );
};

const Wrapper = styled.div`
  display: flex;
  width: 30px;
  height: 30px;
  align-items: center;
  justify-content: center;
  cursor: pointer;
`;
