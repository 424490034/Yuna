import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { Input } from '../Form';
import { Color } from '../../styles/Color';
import { FontSize } from '../../styles/FontSize';
import { FontWeight } from '../../styles/FontWeight';
import { IconPack } from '../Icon';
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

type SearchToggleOptions = {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
};

type TerminalSearchOverlayProps = {
  visible: boolean;
  onClose: () => void;
  onSubmitNext: (query: string, options: SearchToggleOptions) => void;
  onSubmitPrev: (query: string, options: SearchToggleOptions) => void;
  onToggleCase: () => void;
  onToggleCaseSearch: (query: string) => void;
  onToggleWhole: () => void;
  onToggleWholeSearch: (query: string) => void;
  onToggleRegex: () => void;
  onToggleRegexSearch: (query: string) => void;
  options: SearchToggleOptions;
  resultIndex?: number;
  resultCount?: number;
};

export const TerminalSearchOverlay = ({
  visible,
  onClose,
  onSubmitNext,
  onSubmitPrev,
  onToggleCase,
  onToggleCaseSearch,
  onToggleWhole,
  onToggleWholeSearch,
  onToggleRegex,
  onToggleRegexSearch,
  options,
  resultIndex,
  resultCount,
}: TerminalSearchOverlayProps) => {
  const [value, setValue] = useState<string>('');
  const inputRef = useRef<InputRef | null>(null);

  useEffect(() => {
    if (visible) {
      // 自动聚焦输入框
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
          onSubmitPrev(value, options);
        } else {
          onSubmitNext(value, options);
        }
      }
      if (e.key === 'PageUp') {
        e.preventDefault();
        onSubmitPrev(value, options);
      }
      if (e.key === 'PageDown') {
        e.preventDefault();
        onSubmitNext(value, options);
      }
      if (e.altKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        const q = value.trim();
        if (q) {
          onToggleCaseSearch(q);
        } else {
          onToggleCase();
        }
      }
      if (e.altKey && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        const q = value.trim();
        if (q) {
          onToggleWholeSearch(q);
        } else {
          onToggleWhole();
        }
      }
      if (e.altKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        const q = value.trim();
        if (q) {
          onToggleRegexSearch(q);
        } else {
          onToggleRegex();
        }
      }
      if (e.key === 'Escape') {
        onClose();
      }
    },
    [
      onClose,
      onSubmitNext,
      onSubmitPrev,
      onToggleCase,
      onToggleCaseSearch,
      onToggleWhole,
      onToggleWholeSearch,
      onToggleRegex,
      onToggleRegexSearch,
      options,
      value,
    ],
  );

  const isVisible = useMemo(() => visible, [visible]);

  if (!isVisible) {
    return null;
  }

  return (
    <Overlay role="search-dialog" aria-label="终端搜索">
      <Bar>
        <IconPack Comp={Search} size={18} color={Color.TextColor} />
        <SearchInput
          ref={inputRef}
          placeholder="查找（历史记录）"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          allowClear
        />
        <ToggleGroup>
          <ToggleIcon
            aria-label="区分大小写 (Alt+C)"
            title="区分大小写 (Alt+C)"
            $active={options.caseSensitive}
            onClick={() => {
              const q = value.trim();
              if (q) {
                onToggleCaseSearch(q);
              } else {
                onToggleCase();
              }
            }}
          >
            <IconPack
              Comp={Text}
              size={18}
              color={options.caseSensitive ? Color.White : Color.TextColor}
            />
          </ToggleIcon>
          <ToggleIcon
            aria-label="全词匹配 (Alt+W)"
            title="全词匹配 (Alt+W)"
            $active={options.wholeWord}
            onClick={() => {
              const q = value.trim();
              if (q) {
                onToggleWholeSearch(q);
              } else {
                onToggleWhole();
              }
            }}
          >
            <IconPack
              Comp={Word}
              size={18}
              color={options.wholeWord ? Color.White : Color.TextColor}
            />
          </ToggleIcon>
          <ToggleIcon
            aria-label="正则匹配 (Alt+R)"
            title="正则匹配 (Alt+R)"
            $active={options.regex}
            onClick={() => {
              const q = value.trim();
              if (q) {
                onToggleRegexSearch(q);
              } else {
                onToggleRegex();
              }
            }}
          >
            <IconPack
              Comp={SymbolIcon}
              size={18}
              color={options.regex ? Color.White : Color.TextColor}
            />
          </ToggleIcon>
          <NavIcon
            aria-label="上一个 (PageUp)"
            title="上一个 (PageUp)"
            $active={false}
            onClick={() => onSubmitPrev(value, options)}
          >
            <IconPack Comp={Up} size={18} color={Color.TextColor} />
          </NavIcon>
          <NavIcon
            aria-label="下一个 (PageDown)"
            title="下一个 (PageDown)"
            $active={false}
            onClick={() => onSubmitNext(value, options)}
          >
            <IconPack Comp={Down} size={18} color={Color.TextColor} />
          </NavIcon>
          <ResultText aria-live="polite">
            {typeof resultCount === 'number' && resultCount >= 0
              ? resultCount === 0
                ? '无结果'
                : `${typeof resultIndex === 'number' && resultIndex >= 0 ? resultIndex + 1 : 0}/${resultCount}`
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
