// info 编码 CLI 启动对话框（终端/目录选择 + 本次启动模型选择）
// info 差异：无配置展示（配置展示由面板内嵌），无 vscode 终端特殊处理
import { Button, Input } from 'antd';
import { FolderOpenOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { useI18n } from '../../../../i18n';
import type { TerminalInfo } from '../../../../../../../../../../shared/types/codeCli';
import { FieldLabel, FormSection, StyledSelect, ThemeModal } from './configEdit.styles';
import { getPopupContainerOfTrigger } from './configEdit.utils';

// info 启动对话框接口
export interface LaunchDialogProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 工具名称
  toolName: string;
  // info 工作目录
  directory?: string;
  // info 可用终端列表
  terminals: TerminalInfo[];
  // info 选中的终端 id
  selectedTerminal?: string;
  // info 可选模型列表（当前 Provider 配置的主模型 + 备用模型）
  models?: { id: string; name: string }[];
  // info 选中的模型 id（完整 provider/model 格式）
  selectedModelId?: string | null;
  // info 选择模型回调
  onSelectModel?: (modelId: string) => void;
  // info 选择文件夹回调
  onSelectFolder: () => void;
  // info 选择终端回调
  onSelectTerminal: (terminalId: string) => void;
  // info 启动回调
  onLaunch: () => void;
  // info 启动中
  launching: boolean;
  // info 启动副指令草稿值（受控，由父级持有）
  parameters?: string;
  // info 启动副指令草稿变更回调
  onChangeParameters?: (value: string) => void;
  // info 工具是否已安装（未安装时禁用启动，引导先安装）
  installed?: boolean;
  // info 弹窗挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}

// info 目录输入 + 选择按钮行
const DirectoryRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 编码 CLI 启动对话框
export function LaunchDialog({
  open,
  onClose,
  toolName,
  directory,
  terminals,
  selectedTerminal,
  models,
  selectedModelId,
  onSelectModel,
  onSelectFolder,
  onSelectTerminal,
  parameters,
  onChangeParameters,
  onLaunch,
  launching,
  installed = true,
  containerEl,
}: LaunchDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 是否可启动（需已选择工作目录 + 工具已安装；未安装需先完成安装）
  const canLaunch = !!directory && installed;

  return (
    <ThemeModal
      open={open}
      onCancel={onClose}
      title={t('settings.codeCli.dialog.launch.title', { tool: toolName })}
      maskClosable={false}
      getContainer={containerEl ?? undefined}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={launching}>
          {t('settings.codeCli.panel.cancelText')}
        </Button>,
        <Button
          key="launch"
          type="primary"
          onClick={onLaunch}
          loading={launching}
          disabled={!canLaunch}
          title={!installed ? t('settings.codeCli.dialog.launch.notInstalledHint') : undefined}
        >
          {installed ? t('settings.codeCli.version.launch') : t('settings.codeCli.status.notInstalled')}
        </Button>,
      ]}
    >
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.launch.directoryLabel')}</FieldLabel>
        <DirectoryRow>
          <Input
            value={directory ?? ''}
            placeholder={t('settings.codeCli.dialog.launch.directoryPlaceholder')}
            readOnly
          />
          {/* info 选择目录按钮（调系统文件夹对话框） */}
          <Button icon={<FolderOpenOutlined />} onClick={onSelectFolder}>
            {t('settings.codeCli.panel.selectWorkdirButton')}
          </Button>
        </DirectoryRow>
      </FormSection>
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.launch.parametersLabel')}</FieldLabel>
        {/* info 启动副指令输入（追加在启动命令后，如 --auto；启动成功后写回工具配置） */}
        <Input
          value={parameters ?? ''}
          placeholder={t('settings.codeCli.dialog.launch.parametersPlaceholder')}
          onChange={(event) => onChangeParameters?.(event.target.value)}
          disabled={launching}
        />
      </FormSection>
      {terminals.length > 0 && (
        <FormSection>
          <FieldLabel>{t('settings.codeCli.dialog.launch.terminalLabel')}</FieldLabel>
          {/* info 终端选择下拉（默认推荐终端已自动选中） */}
          <StyledSelect
            value={selectedTerminal}
            onChange={(value: string) => onSelectTerminal(value)}
            options={terminals.map((terminal) => ({ label: terminal.name, value: terminal.id }))}
            getPopupContainer={getPopupContainerOfTrigger}
          />
        </FormSection>
      )}
      {models && models.length > 0 && (
        <FormSection>
          <FieldLabel>{t('settings.codeCli.dialog.launch.modelLabel')}</FieldLabel>
          {/* info 本次启动模型选择下拉（来源：当前 Provider 配置的主模型 + 备用模型） */}
          <StyledSelect
            value={selectedModelId ?? undefined}
            onChange={(value: string) => onSelectModel?.(value)}
            options={models.map((model) => ({ label: model.name, value: model.id }))}
            placeholder={t('settings.codeCli.dialog.launch.modelPlaceholder')}
            getPopupContainer={getPopupContainerOfTrigger}
          />
        </FormSection>
      )}
    </ThemeModal>
  );
}
