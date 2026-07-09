import React from 'react';
import styled from 'styled-components';
import {
  ProjectOrderSvgDict,
  ProjectOrderSvgOptions,
} from '../../../../consts/svg';
import { IconPack } from '../../../../../../components/Icon';
import { CheckOne } from '@icon-park/react';
import { Color } from '../../../../../../styles/Color';

type SvgSelectProps = {
  value?: string;
  onChange?: (data: string) => void;
};

export const SvgSelect = ({ value, onChange }: SvgSelectProps) => {
  return (
    <Wrapper>
      {ProjectOrderSvgOptions.map((item) => {
        const SvgComp = ProjectOrderSvgDict[item.value];

        return (
          <SvgWrapper key={item.value} onClick={() => onChange?.(item.value)}>
            <div className="svg">{SvgComp}</div>
            <SelectIcon
              style={{
                opacity: value === item.value ? 1 : 0,
              }}
            >
              <IconPack
                Comp={CheckOne}
                theme="filled"
                size="15"
                color={Color.Primary}
              />
            </SelectIcon>
          </SvgWrapper>
        );
      })}
    </Wrapper>
  );
};

const SelectIcon = styled.div`
  display: inline-block;
  right: 5px;
  top: 5px;
  position: absolute;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  transition: all 0.5;

  &.select svg {
    opacity: 1;
    width: 15px;
    height: 15px;
    padding: 10px;
    border-radius: 15px;
    cursor: pointer;
    transition: all 0.5;
  }
`;

const Wrapper = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
`;

const SvgWrapper = styled.div`
  display: inline-block;
  height: 49px;
  width: 49px;
  position: relative;

  .svg svg {
    height: 44px;
    width: 44px;
    background-color: rgba(128, 128, 128, 0.211);
    border-radius: 15px;
    cursor: pointer;
    transition: background 0.3s ease, transform 0.2s ease;
  }
`;
