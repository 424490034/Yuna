import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { t } from '../../../i18n';
import { DownloaderTheme } from '../../../styles/tokens';
import { DownloaderButton } from '../../../components/ui/Button';
import { useMessage } from '../../../../../hooks/useMessage';
import { ShortcutRecorder } from '../../../commands/ShortcutRecorder';
import { useCommandBindings } from '../../../commands/bindings';
import {
  clearCommandBinding,
  resetAllCommandBindings,
  resetCommandBinding,
  setCommandBinding,
} from '../../../commands/bindings';
import {
  DOWNLOAD_COMMANDS,
  DOWNLOAD_COMMAND_MAP,
} from '../../../../../../../shared/download/commands';
import { getCommandScopeLabel } from '../../../commands/filter';

/** 面板 */
const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

/** 顶部操作 */
const Toolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

/** 提示 */
const Hint = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
`;

/** 分组 */
const Group = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 分组标题 */
const GroupTitle = styled.h4`
  margin: 6px 0;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 8px 0;
  border-bottom: 1px solid
    color-mix(in srgb, var(--dl-border) 50%, transparent);
`;

/** 命令文本 */
const CommandText = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 4px;
`;

/** 命令标题 */
const CommandTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.5;
`;

/** 命令说明 */
const CommandDesc = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
`;

/** 冲突提示 */
const Conflict = styled.span`
  color: var(--dl-destructive);
  font-size: ${DownloaderTheme.fontSize.tiny};
`;

/** 作用域顺序 */
const SCOPES = ['application', 'downloads', 'task'] as const;

/**
 * 快捷键设置面板
 * @returns 快捷键设置面板
 */
export const ShortcutSettingsPanel: React.FC = () => {
  const message = useMessage();
  const { overrides, effective, conflicts } = useCommandBindings();
  const hasOverrides = useMemo(
    () => Object.keys(overrides).length > 0,
    [overrides],
  );

  // 修改快捷键
  const handleCapture = useCallback(
    (commandId: string, accelerator: string) => {
      const result = setCommandBinding(commandId, accelerator);
      if (result.ok) {
        message.success(t('Shortcut saved'));
        return;
      }
      if (result.reason === 'conflict') {
        const conflictName = result.conflictId
          ? t(
              DOWNLOAD_COMMAND_MAP[result.conflictId]?.title ??
                result.conflictId,
            )
          : '';
        message.error(t('Shortcut already used by {0}', { 0: conflictName }));
        return;
      }
      message.error(t('Unsupported shortcut'));
    },
    [message],
  );

  // 恢复单条默认
  const handleReset = useCallback(
    (commandId: string) => {
      resetCommandBinding(commandId);
      message.success(t('Shortcut restored'));
    },
    [message],
  );

  // 清除单条快捷键
  const handleClear = useCallback(
    (commandId: string) => {
      clearCommandBinding(commandId);
      message.success(t('Shortcut cleared'));
    },
    [message],
  );

  // 恢复全部默认
  const handleResetAll = useCallback(() => {
    resetAllCommandBindings();
    message.success(t('All shortcuts restored'));
  }, [message]);

  return (
    <Panel>
      <Toolbar>
        <Hint>{t('Click a shortcut and press the new key combination.')}</Hint>
        <DownloaderButton
          size="sm"
          variant="outline"
          disabled={!hasOverrides}
          onClick={handleResetAll}
        >
          {t('Restore all defaults')}
        </DownloaderButton>
      </Toolbar>
      {SCOPES.map((scope) => (
        <Group key={scope}>
          <GroupTitle>{t(getCommandScopeLabel(scope))}</GroupTitle>
          {DOWNLOAD_COMMANDS.filter((command) => command.scope === scope).map(
            (command) => {
              const accelerator = effective[command.id] ?? null;
              const conflictCount = conflicts[command.id]?.length ?? 0;
              return (
                <Row key={command.id}>
                  <CommandText>
                    <CommandTitle>{t(command.title)}</CommandTitle>
                    <CommandDesc>{t(command.description)}</CommandDesc>
                    {conflictCount > 0 ? (
                      <Conflict>{t('Shortcut conflict detected')}</Conflict>
                    ) : null}
                  </CommandText>
                  <ShortcutRecorder
                    accelerator={accelerator}
                    onCapture={(next) => handleCapture(command.id, next)}
                  />
                  <DownloaderButton
                    size="xs"
                    variant="ghost"
                    onClick={() => handleClear(command.id)}
                  >
                    {t('Clear')}
                  </DownloaderButton>
                  <DownloaderButton
                    size="xs"
                    variant="ghost"
                    disabled={!accelIsOverridden(overrides, command.id)}
                    onClick={() => handleReset(command.id)}
                  >
                    {t('Reset shortcut')}
                  </DownloaderButton>
                </Row>
              );
            },
          )}
        </Group>
      ))}
    </Panel>
  );
};

/**
 * 判断是否已覆盖默认快捷键
 * @param overrides 覆盖表
 * @param commandId 命令标识
 * @returns 是否已覆盖
 */
const accelIsOverridden = (
  overrides: Record<string, string | null>,
  commandId: string,
): boolean => Object.prototype.hasOwnProperty.call(overrides, commandId);
