import { FocusEvent, memo, useCallback } from 'react';
import styled from 'styled-components';
import { Search } from '@icon-park/react';
import { IconPack } from '../../../../../../../../../components/Icon';

type LaunchpadSearchProps = {
  value: string;
  onChange: (value: string) => void;
};

/* info WacOS Launchpad 搜索框（launchpad.rs:1034-1036, panels.md §1 launchpad.search）：
   Tahoe 480×40、y=24、胶囊 radius h/2、水平居中；Sequoia 300×30 r7。
   玻璃底 rgba 暗亮自适应，1px 内描边，放大镜 12×12 位于 left+8。 */
export const LaunchpadSearch = memo(({ value, onChange }: LaunchpadSearchProps) => {
  const handleClear = useCallback(() => {
    onChange('');
  }, [onChange]);

  return (
    <SearchWrap>
      <SearchIconWrap>
        <IconPack Comp={Search} size={14} />
      </SearchIconWrap>
      <SearchInput
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="搜索"
        aria-label="搜索应用"
        spellCheck={false}
        onKeyDown={(e) => {
          // info Esc 清空/失焦（macOS Launchpad 行为）
          if (e.key === 'Escape') {
            e.currentTarget.blur();
            if (value) handleClear();
          }
        }}
      />
      {value ? <ClearButton onClick={handleClear} aria-label="清空">×</ClearButton> : null}
    </SearchWrap>
  );
});

LaunchpadSearch.displayName = 'LaunchpadSearch';

const SearchWrap = styled.div`
  position: relative;
  width: 480px;
  max-width: 60%;
  height: 40px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  border-radius: 20px;
  background: var(--wacos-menubar-veil);
  border: 1px solid var(--wacos-rim-outer);
  color: var(--wacos-text-primary);
  backdrop-filter: blur(24px) saturate(1.4);
  -webkit-backdrop-filter: blur(24px) saturate(1.4);
  transition: border-color 120ms ease;

  &:focus-within {
    /* info focus ring = accent @ .55, 3px, outset 1.5（panels.md settings search 同源） */
    box-shadow: 0 0 0 3px rgba(0, 99, 224, 0.55);
    border-color: transparent;
  }
`;

const SearchIconWrap = styled.div`
  position: absolute;
  left: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  opacity: 0.6;
  pointer-events: none;
`;

const SearchInput = styled.input`
  flex: 1;
  height: 100%;
  padding: 0 34px 0 34px;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--wacos-text-primary);
  font-size: 13px;
  text-align: center;

  &::placeholder {
    color: var(--wacos-text-secondary);
    opacity: 0.8;
  }

  &:focus {
    text-align: left;
  }
`;

const ClearButton = styled.button`
  position: absolute;
  right: 8px;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--wacos-text-secondary);
  font-size: 15px;
  cursor: pointer;

  &:hover {
    color: var(--wacos-text-primary);
    background: rgba(255, 255, 255, 0.12);
  }
`;
