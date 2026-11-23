import React from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { t } from '../i18n';
import { useWindowWrapperConfigContext } from '../../../providers/windowWrapperConfig';
import { DownloaderTheme } from '../styles/tokens';
import { DownloaderButton } from '../components/ui/Button';
import { DOWNLOAD_COMMANDS } from '../../../../../shared/download/commands';
import {
  findAcceleratorConflicts,
  formatAccelerator,
} from '../../../../../shared/download/accelerators';
import { getCommandScopeLabel } from './filter';

/** 列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 56vh;
  overflow: auto;
`;

/** 分组标题 */
const GroupTitle = styled.div`
  margin-top: 10px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};

  &:first-child {
    margin-top: 0;
  }
`;

/** 行 */
const Row = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 34px;
  padding: 4px 0;
  border-bottom: 1px solid
    color-mix(in srgb, var(--dl-border) 50%, transparent);
`;

/** 命令文本 */
const CommandText = styled.span`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
`;

/** 命令标题 */
const CommandTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 命令说明 */
const CommandDesc = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
`;

/** 快捷键 */
const Shortcut = styled.span`
  flex-shrink: 0;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 快捷键帮助属性 */
interface ShortcutsHelpDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 生效快捷键 */
  bindings: Record<string, string | null>;
  /** 打开设置 */
  onOpenSettings: () => void;
}

/** 作用域顺序 */
const SCOPES = ['application', 'downloads', 'task'] as const;

/**
 * 快捷键帮助
 * @param props 帮助属性
 * @returns 快捷键帮助元素
 */
export const ShortcutsHelpDialog: React.FC<ShortcutsHelpDialogProps> = ({
  open,
  onClose,
  bindings,
  onOpenSettings,
}) => {
  const { containerId } = useWindowWrapperConfigContext();
  const conflicts = findAcceleratorConflicts(bindings);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      centered
      destroyOnHidden
      title={t('Keyboard shortcuts')}
      width="min(680px, calc(100% - 24px))"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      footer={
        <DownloaderButton size="sm" onClick={onOpenSettings}>
          {t('Customize shortcuts')}
        </DownloaderButton>
      }
    >
      <List>
        {SCOPES.map((scope) => (
          <React.Fragment key={scope}>
            <GroupTitle>{t(getCommandScopeLabel(scope))}</GroupTitle>
            {DOWNLOAD_COMMANDS.filter((command) => command.scope === scope).map(
              (command) => {
                const accelerator = bindings[command.id] ?? null;
                const conflict = conflicts[command.id]?.length ?? 0;
                return (
                  <Row key={command.id}>
                    <CommandText>
                      <CommandTitle>{t(command.title)}</CommandTitle>
                      <CommandDesc>{t(command.description)}</CommandDesc>
                    </CommandText>
                    <Shortcut>
                      {conflict > 0
                        ? t('Conflict')
                        : formatAccelerator(accelerator) || t('Unbound')}
                    </Shortcut>
                  </Row>
                );
              },
            )}
          </React.Fragment>
        ))}
      </List>
    </Modal>
  );
};
