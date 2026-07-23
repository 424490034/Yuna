/**
 * NotepadSearchOverlay - 记事本查找面板
 *
 * 参考 TerminalSearchOverlay 实现，提供文本查找功能。
 * 支持区分大小写、全词匹配、正则匹配、上下导航。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Input } from '../../../../components/Form';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { IconPack } from '../../../../components/Icon';
import {
  CloseSmall,
  Search,
  Text,
  Word,
  Up,
  Down,
  Symbol as SymbolIcon,
} from '@icon-park/react';
import type { InputRef } from 'antd';
import type { SearchOptions } from '../../types/document';

export type { SearchOptions };

type NotepadSearchOverlayProps = {
  visible: boolean;
  onClose: () => void;
  onFindNext: (query: string) => void;
  onFindPrev: (query: string) => void;
  resultIndex: number;
  resultCount: number;
  onSearchOptionsChange?: (options: SearchOptions) => void;
};

export const NotepadSearchOverlay = ({
  visible,
  onClose,
  onFindNext,
  onFindPrev,
  resultIndex,
  resultCount,
  onSearchOptionsChange,
}: NotepadSearchOverlayProps) => {
  const [value, setValue] = useState<string>('');
  const [options, setOptions] = useState<SearchOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });
  const inputRef = useRef<InputRef | null>(null);

  useEffect(() => {
    if (visible) {
      setTimeout(() => {
        inputRef.current?.focus({ cursor: 'end' });
      }, 0);
    }
  }, [visible]);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setValue(e.target.value);
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        if (e.shiftKey) {
          onFindPrev(value);
        } else {
          onFindNext(value);
        }
      }
      if (e.key === 'Escape') {
        onClose();
      }
    },
    [onClose, onFindNext, onFindPrev, value],
  );

  const toggleCase = useCallback(() => {
    setOptions((prev) => {
      const next = { ...prev, caseSensitive: !prev.caseSensitive };
      onSearchOptionsChange?.(next);
      return next;
    });
  }, [onSearchOptionsChange]);

  const toggleWhole = useCallback(() => {
    setOptions((prev) => {
      const next = { ...prev, wholeWord: !prev.wholeWord };
      onSearchOptionsChange?.(next);
      return next;
    });
  }, [onSearchOptionsChange]);

  const toggleRegex = useCallback(() => {
    setOptions((prev) => {
      const next = { ...prev, regex: !prev.regex };
      onSearchOptionsChange?.(next);
      return next;
    });
  }, [onSearchOptionsChange]);

  const isVisible = useMemo(() => visible, [visible]);

  if (!isVisible) {
    return null;
  }

  return (
    <Overlay role="search-dialog" aria-label="查找">
      <Bar>
        <IconPack Comp={Search} size={18} color={Color.TextColor} />
        <SearchInput
          ref={inputRef}
          placeholder="查找"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          allowClear
        />
        <ToggleGroup>
          <ToggleIcon
            aria-label="区分大小写"
            title="区分大小写"
            $active={options.caseSensitive}
            onClick={toggleCase}
          >
            <IconPack
              Comp={Text}
              size={18}
              color={options.caseSensitive ? Color.White : Color.TextColor}
            />
          </ToggleIcon>
          <ToggleIcon
            aria-label="全词匹配"
            title="全词匹配"
            $active={options.wholeWord}
            onClick={toggleWhole}
          >
            <IconPack
              Comp={Word}
              size={18}
              color={options.wholeWord ? Color.White : Color.TextColor}
            />
          </ToggleIcon>
          <ToggleIcon
            aria-label="正则匹配"
            title="正则匹配"
            $active={options.regex}
            onClick={toggleRegex}
          >
            <IconPack
              Comp={SymbolIcon}
              size={18}
              color={options.regex ? Color.White : Color.TextColor}
            />
          </ToggleIcon>
          <NavIcon
            aria-label="上一个"
            title="上一个"
            $active={false}
            onClick={() => onFindPrev(value)}
          >
            <IconPack Comp={Up} size={18} color={Color.TextColor} />
          </NavIcon>
          <NavIcon
            aria-label="下一个"
            title="下一个"
            $active={false}
            onClick={() => onFindNext(value)}
          >
            <IconPack Comp={Down} size={18} color={Color.TextColor} />
          </NavIcon>
          <ResultText aria-live="polite">
            {resultCount >= 0
              ? resultCount === 0
                ? '无结果'
                : `${resultIndex >= 0 ? resultIndex + 1 : 0}/${resultCount}`
              : ''}
          </ResultText>
        </ToggleGroup>
        <CloseButton title="关闭搜索 (Esc)" onClick={onClose}>
          <IconPack Comp={CloseSmall} size={18} color={Color.TextColor} />
        </CloseButton>
      </Bar>
    </Overlay>
  );
};

const Overlay = styled.div`
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 9999;
  background: ${Color.BackgroundSecondary};
  border: 1px solid ${Color.BorderPrimary};
  border-radius: 10px;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
  color: ${Color.TextColor};
`;

const Bar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
`;

const SearchInput = styled(Input)`
  width: 300px;
  height: 28px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  background: ${Color.BackgroundPrimary} !important;
  border-color: ${Color.BorderPrimary} !important;
  border-radius: 6px;
  padding: 0 10px;

  input {
    background: ${Color.BackgroundPrimary} !important;
    color: ${Color.TextColor} !important;
    caret-color: ${Color.TextColor} !important;
  }

  input::placeholder {
    color: ${Color.TextSecondary} !important;
  }
`;

const CloseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  background: transparent;
  border: 1px solid ${Color.BorderPrimary};
  cursor: pointer;
  &:hover {
    background: ${Color.BackgroundSecondary};
  }
`;

const ToggleGroup = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 4px;
`;

const ToggleIcon = styled.button<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  background: ${(p) =>
    p.$active ? Color.ActionsColor : Color.BackgroundSecondary};
  color: ${(p) => (p.$active ? Color.White : Color.TextColor)};
  border: 1px solid ${Color.BorderPrimary};
  cursor: pointer;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  &:hover {
    background: ${(p) =>
      p.$active ? Color.ActionsColor : Color.BackgroundPrimary};
  }
`;

const NavIcon = styled(ToggleIcon)`
  min-width: 28px;
  width: 28px;
  padding: 0;
`;

const ResultText = styled.span`
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid ${Color.BorderPrimary};
  color: ${Color.TextSecondary};
  background: ${Color.BackgroundPrimary};
  font-size: ${FontSize.Small};
`;