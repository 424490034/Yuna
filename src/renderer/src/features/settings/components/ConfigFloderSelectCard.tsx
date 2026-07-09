import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../components/Icon';
import { Send, Workbench } from '@icon-park/react';
import { Icon } from '@icon-park/react/lib/runtime';
import { Button, Input, Space, Tooltip } from 'antd';
import { Color } from '../../../styles/Color';
import { InputProps } from 'antd/lib';
import { openFileDialog } from '../../../utils/ipcRenderer';

type ConfigFloderSelectCardProps = {
  value?: string;
  onChange?: (data?: string) => void;
  icon?: Icon;
  onSubmit?: (data?: string) => void;
  submitIcon?: Icon;
  label: string;
  desc?: string;
  submitTooltip?: string;
  loading?: boolean;
  inputProps?: InputProps;
};

export const ConfigFloderSelectCard = ({
  value,
  onChange,
  icon = Workbench,
  onSubmit,
  submitIcon = Send,
  label,
  desc,
  submitTooltip,
  loading,
  inputProps = {},
}: ConfigFloderSelectCardProps) => {
  const [val, setVal] = useState<string>();

  const valueMerge = useMemo(() => {
    if (value !== undefined) {
      return value;
    }
    return val;
  }, [val, value]);

  const disabledMerge = useMemo(() => {
    return Boolean(loading || inputProps?.disabled);
  }, [inputProps?.disabled, loading]);

  const handleChange = useCallback(
    (data: string) => {
      setVal(data);
      onChange?.(data);
    },
    [onChange],
  );

  const handleChoosePath = useCallback(async () => {
    if (disabledMerge) {
      return;
    }

    const newPath = await openFileDialog(
      (valueMerge ?? '').replaceAll('/', '\\'),
    );

    if (typeof newPath === 'string') {
      handleChange(newPath);
    }
  }, [disabledMerge, handleChange, valueMerge]);

  const submitComp = useMemo(() => {
    if (!onSubmit) {
      return <></>;
    }

    if (submitTooltip) {
      <Tooltip title={submitTooltip}>
        <Button
          loading={loading}
          style={{
            padding: '0 10px',
            background: 'rgba(0,0,0,0)',
          }}
          onClick={() => onSubmit(valueMerge)}
        >
          <IconPack
            Comp={submitIcon}
            style={{
              fontSize: 16,
              color: '#2c68ff',
            }}
          />
        </Button>
      </Tooltip>;
    }

    return (
      <Button
        loading={loading}
        style={{
          padding: '0 10px',
          background: 'rgba(0,0,0,0)',
        }}
        onClick={() => onSubmit(valueMerge)}
      >
        <IconPack
          Comp={submitIcon}
          style={{
            fontSize: 16,
            color: '#2c68ff',
          }}
        />
      </Button>
    );
  }, [loading, onSubmit, submitIcon, submitTooltip, valueMerge]);

  return (
    <OptionWrapper className="tile">
      <span className="settingsIcon">
        <IconPack Comp={icon} size={20} />
      </span>
      <div
        style={{
          flex: 1,
        }}
      >
        <p>{label}</p>
        {desc && <p className="tile_desc">{desc}</p>}
      </div>
      <Space.Compact>
        <StyledFolderInput
          {...inputProps}
          value={valueMerge}
          allowClear
          onClick={!disabledMerge ? handleChoosePath : undefined}
          onChange={(e) => {
            if (e.target.value === '') {
              handleChange('');
            }
          }}
          disabled={disabledMerge}
        />
        {submitComp}
      </Space.Compact>
    </OptionWrapper>
  );
};

const OptionWrapper = styled.div`
  padding-right: 16px;
  margin-bottom: 7;
`;

const StyledFolderInput = styled(Input)`
  text-indent: 12px;
  background: white;
  height: 32px;
  width: calc(300px - 32px);
  border: 0;
  border-bottom: 1px solid ${Color.DisableColor};
  border-radius: 4px;
  padding: 12px;
  margin: 8px 16px 20px;
  color: var(--dark-txt);
  transition: all 0.5s;
  .close_icon {
    opacity: 0;
    transition: all 0.5s;
  }
  &:hover {
    background: rgb(255 255 255 / 33%);
    transition: all 0.5s;
    .close_icon {
      opacity: 1;
    }
  }
  &:focus {
    border-bottom: 2px solid var(--clrPrm);
    transition: all 0.5s;
    .close_icon {
      opacity: 1;
    }
  }
  &:focus-visible {
    outline: none;
  }

  &::placeholder {
    color: rgb(var(--txt_clr-rgb) / 66%);
  }
`;
