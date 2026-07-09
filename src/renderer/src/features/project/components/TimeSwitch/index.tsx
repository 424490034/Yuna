import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled, { CSSProperties } from 'styled-components';
import { TimeSwitchDict, TimeSwitchOptions } from './consts';
import { ProjectFilterKeys } from '../../../../../../main/utils/nodeServer/types';

type TimeSwitchProps = {
  timeKey: ProjectFilterKeys;
  onSelect: (key: ProjectFilterKeys) => void;
  hiddenKeys?: ProjectFilterKeys[];
};

const TimeSwitch = ({ timeKey, onSelect, hiddenKeys }: TimeSwitchProps) => {
  const timeSwitchRef = useRef<HTMLDivElement | null>(null);

  const [offsetLeft, setOffsetLeft] = useState(0);
  const [offsetWidth, setOffsetWidth] = useState(35);
  const [selectLength, setSelectLength] = useState(0);

  const borderRadius: CSSProperties = useMemo(() => {
    if (selectLength === 0) {
      return {
        borderTopLeftRadius: 8,
        borderBottomLeftRadius: 8,
      };
    }

    if (selectLength === TimeSwitchOptions.length - 1) {
      return {
        borderTopRightRadius: 8,
        borderBottomRightRadius: 8,
      };
    }

    return {};
  }, [selectLength]);

  const handleGetInItWidth = useCallback(() => {
    setOffsetWidth(
      (timeSwitchRef.current?.firstChild as HTMLDivElement)?.offsetWidth
    );
  }, []);

  useEffect(() => {
    setTimeout(() => {
      handleGetInItWidth();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <TimeSwitchWrapper ref={timeSwitchRef}>
      {TimeSwitchOptions.map((item, index) => {
        if (hiddenKeys && hiddenKeys.indexOf(item.value) !== -1) {
          return;
        }
        return (
          <TimeWrapper
            key={item.value}
            className={item.value === timeKey ? 'select' : ''}
            onClick={(e) => {
              setOffsetLeft((e.target as HTMLElement).offsetLeft);
              setOffsetWidth((e.target as HTMLElement).offsetWidth);
              setSelectLength(index);
              onSelect(item.value);
            }}
          >
            {item.label}
          </TimeWrapper>
        );
      })}

      <TimeSelection
        style={{
          width: offsetWidth,
          left: offsetLeft,
          ...borderRadius,
        }}
      />
    </TimeSwitchWrapper>
  );
};

export { TimeSwitch, ProjectFilterKeys, TimeSwitchDict, TimeSwitchOptions };

const TimeSwitchWrapper = styled.div`
  min-width: 79px;
  height: 24px;
  background-color: #e7e7e7;
  border-radius: 8px;
  display: flex;
  align-items: center;
  padding: 2px;
  position: relative;
`;

const TimeWrapper = styled.div`
  min-width: 35px;
  height: 20px;
  font-size: 12px;
  text-align: center;
  line-height: 22px;
  color: #adb4b6;
  cursor: pointer;
  transition: all 0.5s;
  position: relative;
  z-index: 4;
  padding: 0 8px;

  &.select {
    border-radius: 8px;
    transition: all 0.5s;
    color: #555758;
  }
`;

const TimeSelection = styled.div`
  position: absolute;
  height: calc(100% - 2px);
  margin: 1px;
  z-index: 1;
  left: 0;
  top: 2;
  bottom: 0;
  transition: 0.15s ease;
  background-color: #fff;
`;
