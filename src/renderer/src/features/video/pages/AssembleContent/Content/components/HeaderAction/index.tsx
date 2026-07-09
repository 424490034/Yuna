import { Button, Tooltip } from 'antd';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../styles/Color';
import { IconPack } from '../../../../../../../components/Icon';
import { DeleteThemes, FileAdditionOne, Refresh } from '@icon-park/react';
import { SyncOutlined } from '@ant-design/icons';
import {
  useGetComposeConfig,
  useEditComposeConfig,
} from '../../../../../apis/compose';

type HeaderActionProps = {
  onOpenModal: () => void;
  onRefresh: () => void;
};

export const HeaderAction = ({ onOpenModal, onRefresh }: HeaderActionProps) => {
  const [{ data: taskConfig }] = useGetComposeConfig();
  const [{ loading: autoLoading }, editConfig] = useEditComposeConfig();

  const handleOpenAutoCompose = useCallback(async () => {
    const isOpen = !taskConfig?.autoCompose;
    await editConfig({ data: { autoCompose: isOpen } });
  }, [editConfig, taskConfig?.autoCompose]);

  return (
    <Wrapper>
      <StyledButton
        onClick={onOpenModal}
        icon={<IconPack Comp={FileAdditionOne} />}
      >
        添加任务
      </StyledButton>
      <StyledButton
        className="ghost"
        type="primary"
        ghost
        icon={<IconPack Comp={DeleteThemes} />}
      >
        清空任务
      </StyledButton>
      <Tooltip title="开启后,拼装完成后,会自动进行队列中下一任务">
        <StyledButton
          className={!taskConfig?.autoCompose ? 'ghost' : undefined}
          type="primary"
          loading={autoLoading}
          ghost={!taskConfig?.autoCompose}
          onClick={handleOpenAutoCompose}
          icon={<SyncOutlined spin={!!taskConfig?.composing} />}
        >
          {taskConfig?.autoCompose ? '关闭' : '开启'}自动拼装
        </StyledButton>
      </Tooltip>
      <StyledButton
        className="ghost"
        type="primary"
        ghost
        icon={<IconPack Comp={Refresh} />}
        onClick={onRefresh}
      >
        立即刷新
      </StyledButton>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: flex;
  align-items: center;
  width: 100%;
  margin: 15px 0;
`;

const StyledButton = styled(Button)`
  margin-right: 12px;
  border-color: ${Color.WhiteBorderColor} !important;
  min-width: 106px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.5s;
`;
