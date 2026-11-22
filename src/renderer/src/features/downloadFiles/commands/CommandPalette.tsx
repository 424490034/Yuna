import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { t } from '../i18n';
import { useWindowWrapperConfigContext } from '../../../providers/windowWrapperConfig';
import { DownloaderTheme } from '../styles/tokens';
import type { DownloadCommandContext } from '../../../../../shared/download/commands';
import {
  findAcceleratorConflicts,
  formatAccelerator,
} from '../../../../../shared/download/accelerators';
import { executeDownloadCommand } from './registry';
import {
  filterDownloadCommands,
  getCommandScopeLabel,
} from './filter';

/** 搜索框 */
const SearchInput = styled.input`
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.body};
  outline: none;

  &:focus {
    border-color: var(--dl-ring);
  }
`;

/** 列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 46vh;
  margin-top: 10px;
  overflow: auto;
`;

/** 命令项 */
const Item = styled.button<{ $active: boolean; $disabled: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 46px;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: ${(props) => (props.$active ? 'var(--dl-accent)' : 'transparent')};
  color: ${(props) =>
    props.$disabled ? 'var(--dl-muted-foreground)' : 'var(--dl-foreground)'};
  text-align: left;
  cursor: ${(props) => (props.$disabled ? 'not-allowed' : 'pointer')};
  opacity: ${(props) => (props.$disabled ? 0.6 : 1)};
  outline: none;
`;

/** 命令文本 */
const ItemText = styled.span`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
`;

/** 命令标题 */
const ItemTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 命令说明 */
const ItemDesc = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 命令快捷键 */
const Shortcut = styled.span`
  flex-shrink: 0;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 空状态 */
const Empty = styled.div`
  padding: 24px 0;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  text-align: center;
`;

/** 命令面板属性 */
interface CommandPaletteProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 启用上下文 */
  context: DownloadCommandContext;
  /** 生效快捷键 */
  bindings: Record<string, string | null>;
}

/**
 * 命令面板
 * @param props 面板属性
 * @returns 命令面板元素
 */
export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  context,
  bindings,
}) => {
  const { containerId } = useWindowWrapperConfigContext();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const results = useMemo(
    () => filterDownloadCommands(query, context),
    [query, context],
  );
  const conflicts = useMemo(
    () => findAcceleratorConflicts(bindings),
    [bindings],
  );

  // 打开或过滤结果变化时重置选中项
  useEffect(() => {
    setActiveIndex(0);
  }, [open, query]);

  // 执行命令项
  const runCommand = useCallback(
    (commandId: string) => {
      executeDownloadCommand(commandId);
      onClose();
    },
    [onClose],
  );

  // 键盘导航
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => Math.min(results.length - 1, prev + 1));
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => Math.max(0, prev - 1));
        return;
      }
      if (event.key === 'Enter') {
        const target = results[activeIndex];
        if (target?.enabled) {
          event.preventDefault();
          runCommand(target.command.id);
        }
      }
    },
    [activeIndex, results, runCommand],
  );

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      destroyOnHidden
      title={t('Command palette')}
      width="min(560px, calc(100% - 24px))"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
    >
      <SearchInput
        autoFocus
        value={query}
        placeholder={t('Search commands')}
        aria-label={t('Search commands')}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <List>
        {results.length === 0 ? (
          <Empty>{t('No matching commands')}</Empty>
        ) : (
          results.map((item, index) => {
            const accelerator = bindings[item.command.id] ?? null;
            const conflict = conflicts[item.command.id]?.length ?? 0;
            return (
              <Item
                key={item.command.id}
                type="button"
                $active={index === activeIndex}
                $disabled={!item.enabled}
                disabled={!item.enabled}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => runCommand(item.command.id)}
              >
                <ItemText>
                  <ItemTitle>{t(item.command.title)}</ItemTitle>
                  <ItemDesc>
                    {t(getCommandScopeLabel(item.command.scope))} ·{' '}
                    {t(item.command.description)}
                  </ItemDesc>
                </ItemText>
                <Shortcut>
                  {conflict > 0
                    ? t('Conflict')
                    : formatAccelerator(accelerator) || t('Unbound')}
                </Shortcut>
              </Item>
            );
          })
        )}
      </List>
    </Modal>
  );
};
