import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled, { CSSProperties } from 'styled-components';
import { TabOption } from '../../../../../../../../../../types';
import { CreateProjectTabKeys } from '../../consts';

type CreateTypeSwitchProps = {
  tabs: TabOption<CreateProjectTabKeys>[];
  value: CreateProjectTabKeys;
  handleChange: (data: CreateProjectTabKeys) => void;
};

export const CreateTypeSwitch = ({
  tabs,
  value,
  handleChange,
}: CreateTypeSwitchProps) => {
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

    if (selectLength === tabs.length - 1) {
      return {
        borderTopRightRadius: 8,
        borderBottomRightRadius: 8,
      };
    }

    return {};
  }, [selectLength, tabs.length]);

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
    <RadioWrapper ref={timeSwitchRef}>
      {tabs.map((item, index) => {
        return (
          <RadioBasicsWrapper
            key={item.value}
            className={item.value === value ? 'select' : ''}
            onClick={(e) => {
              setOffsetLeft((e.target as HTMLElement).offsetLeft);
              setOffsetWidth((e.target as HTMLElement).offsetWidth);
              setSelectLength(index);
              handleChange(item.value);
            }}
          >
            {item.label}
          </RadioBasicsWrapper>
        );
      })}

      <RadioSelection
        style={{
          width: offsetWidth,
          left: offsetLeft,
          ...borderRadius,
        }}
      />
    </RadioWrapper>
  );
};

const RadioWrapper = styled.div`
  min-width: 79px;
  height: 30px;
  background-color: #e7e7e7;
  border-radius: 8px;
  display: flex;
  align-items: center;
  padding: 2px;
  position: relative;
`;

const RadioBasicsWrapper = styled.div`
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
  padding: 0 12px;

  &.select {
    border-radius: 8px;
    transition: all 0.5s;
    color: #555758;
  }
`;

const RadioSelection = styled.div`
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
