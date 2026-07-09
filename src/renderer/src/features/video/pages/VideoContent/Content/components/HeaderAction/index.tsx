import { Button, Tooltip } from 'antd';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../styles/Color';
import { IconPack } from '../../../../../../../components/Icon';
import { DeleteThemes, FileAdditionOne } from '@icon-park/react';
import { FormatFormList } from '../CreateFormatModal/consts/form';
import { useVideoGlobalConfigContext } from '../../../providers/videoGlobalConfig';
import { SyncOutlined } from '@ant-design/icons';
import { useEditVideoTaskConfig } from '../../../../../apis/videoConfig';
import { Select } from '../../../../../../../components/Form';
import {
  VideoFilterStatus,
  VideoFilterStatusOptions,
} from '../../../consts/filterVideo';

type HeaderActionProps = {
  onOpenModal: (list?: FormatFormList[]) => void;
};

export const HeaderAction = ({ onOpenModal }: HeaderActionProps) => {
  const {
    filterStatus,
    onUpdateFilterStatus,
    taskConfig,
    onRefreshTaskConfig,
  } = useVideoGlobalConfigContext();

  const [{ loading: autoLoading }, updateTaskConfig] = useEditVideoTaskConfig();

  const handleSelectChange = useCallback(
    (text: VideoFilterStatus) => {
      onUpdateFilterStatus(text);
    },
    [onUpdateFilterStatus],
  );

  const handleOpenAutoFormat = useCallback(async () => {
    const isOpen = !taskConfig?.autoFormat;

    await updateTaskConfig({
      data: {
        autoFormat: isOpen,
      },
    });
    onRefreshTaskConfig();
  }, [onRefreshTaskConfig, taskConfig?.autoFormat, updateTaskConfig]);
  return (
    <Wrapper>
      <StyledButton
        onClick={() => onOpenModal()}
        type="primary"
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
      <Tooltip title="开启后,视频转码完成后,会自动进行队列中视频转码">
        <StyledButton
          className={!taskConfig?.autoFormat ? 'ghost' : undefined}
          type={taskConfig?.autoFormat ? 'primary' : 'default'}
          loading={autoLoading}
          ghost={!taskConfig?.autoFormat}
          style={{
            color: taskConfig?.autoFormat ? Color.White : Color.WhiteTextColor,
          }}
          onClick={handleOpenAutoFormat}
          icon={<SyncOutlined spin={taskConfig?.formating} />}
        >
          {taskConfig?.autoFormat ? '关闭' : '开启'}自动转码
        </StyledButton>
      </Tooltip>
      <SelectWrapper>
        <Select<VideoFilterStatus>
          value={filterStatus}
          style={{ width: 120 }}
          onChange={handleSelectChange}
          options={VideoFilterStatusOptions}
          allowClear={false}
        />
      </SelectWrapper>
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

  &.ghost:hover {
    color: ${Color.Primary} !important;
    border-color: ${Color.Primary} !important;
  }
`;

const SelectWrapper = styled.div`
  display: inline-block;
  margin-right: 12px;
`;
