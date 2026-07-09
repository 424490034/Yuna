import React, { useCallback } from 'react';
import styled from 'styled-components';
import { DesktopTagsOptions } from '../../../consts/videoDesktopTags';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { useMessage } from '../../../../../hooks/useMessage';

type VideoTagsFieldProps = {
  value?: string[];
  onChange?: (data: string[]) => void;
};

export const VideoTagsField = ({
  value = [],
  onChange,
}: VideoTagsFieldProps) => {
  const { info } = useMessage();

  const handleSelect = useCallback(
    (data: string) => {
      const isActive = value.indexOf(data) !== -1;
      if (value.length >= 3 && !isActive) {
        info('最多可选择3个');
        return;
      }

      if (isActive) {
        onChange?.(value.filter((res) => res !== data));
      } else {
        onChange?.([...value, data]);
      }
    },
    [info, onChange, value]
  );

  return (
    <Wrapper>
      {DesktopTagsOptions.map((item, index) => {
        const isActive = value.indexOf(item.value) !== -1;

        return (
          <div
            className={isActive ? 'tag active' : 'tag'}
            onClick={() => handleSelect(item.value)}
            key={index}
          >
            <span>{item.label}</span>
          </div>
        );
      })}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 500px;

  .tag {
    cursor: pointer;
    float: left;
    min-width: 80px;
    height: 36px;
    padding: 8px;
    position: relative;
    text-align: center;
    color: ${VideoDesktopColor.TitleColor};
    &::after {
      position: absolute;
      display: table;
      content: ' ';
      right: 0;
      top: 12px;
      width: 1px;
      height: 14px;
      background: rgba(255, 255, 255, 0.2);
    }
  }
  & .active span {
    border: 1px solid rgba(63, 151, 255, 0.6);
    border-radius: 100px;
  }
  & .tag span {
    display: block;
    line-height: 14px;
    height: 22px;
    padding: 3px 0px;
    cursor: pointer;
  }
`;
