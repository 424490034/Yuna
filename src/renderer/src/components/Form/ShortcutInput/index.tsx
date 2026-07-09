import React, { useCallback, useRef } from 'react';
import styled, { CSSProperties } from 'styled-components';
import { ElectronKeyMap } from '../../../consts/keyMap';
import { Color } from '../../../styles/Color';
import { Input } from 'antd';
import { CloseCircleOutlined } from '@ant-design/icons';

interface ShortcutInputProps {
  value?: string;
  onChange?: (newValue: string) => void;
  className?: string;
  style?: CSSProperties;
}

const capitalizeFirstLetter = (str: string) => {
  if (!str) return str; // 空字符串不做处理
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
};

export const ShortcutInput: React.FC<ShortcutInputProps> = ({
  value,
  onChange,
  className,
  style = {},
}) => {
  const keysPressed = useRef<Set<string>>(new Set()); // 追踪按下的按键

  // 格式化按键显示
  const formatKey = useCallback((key: string): string => {
    const keyMap: { [key: string]: string } = ElectronKeyMap;
    return keyMap[key] || capitalizeFirstLetter(key);
  }, []);

  // 处理键盘按下事件
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      event.preventDefault(); // 阻止默认行为
      // 使用 event.code 来区分物理按键位置，而不是 event.key
      const key = event.code.toLowerCase();
      keysPressed.current.add(key);

      // 生成快捷键组合字符串并通过 onChange 抛出
      const newValue = Array.from(keysPressed.current)
        .map((k) => formatKey(k))
        .join(' + ');
      onChange?.(newValue);
    },
    [formatKey, onChange]
  );

  // 处理键盘松开事件
  const handleKeyUp = useCallback((event: KeyboardEvent) => {
    event.preventDefault(); // 阻止默认行为
    // 使用 event.code 来区分物理按键位置，与 handleKeyDown 保持一致
    const key = event.code.toLowerCase();
    keysPressed.current.delete(key);

    // 不清空输入框，保持最后一次的快捷键显示
  }, []);

  // 监听器添加和移除
  const handleFocus = useCallback(() => {
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('keyup', handleKeyUp, true);
  }, [handleKeyDown, handleKeyUp]);

  const handleBlur = useCallback(() => {
    document.removeEventListener('keydown', handleKeyDown, true);
    document.removeEventListener('keyup', handleKeyUp, true);
    keysPressed.current.clear(); // 清空按键状态
  }, [handleKeyDown, handleKeyUp]);

  const handleClear = useCallback(() => {
    onChange?.('');
  }, [onChange]);

  const suffix = (
    <CloseCircleOutlined
      onClick={handleClear}
      className="close_icon"
      style={{
        fontSize: 16,
        color: 'rgb(var(--txt_clr-rgb) / 60%)',
      }}
    />
  );

  return (
    <SearchInput
      type="text"
      value={value}
      placeholder="点击输入快捷键"
      readOnly
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={className}
      suffix={suffix}
      style={{
        width: '200px',
        padding: '0 10px',
        ...style,
      }}
      onClear={handleClear}
    />
  );
};

const SearchInput = styled(Input)`
  text-indent: 12px;
  background: white;
  height: 32px;
  width: calc(300px - 32px);
  border: 0;
  border-bottom: 1px solid ${Color.DisableColor};
  border-radius: 4px;
  padding: 8px;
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
