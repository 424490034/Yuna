// info 编码 CLI 启动对话框组件
// info 启动对话框（终端/目录选择 + 当前配置摘要）
// info 差异：无 CurrentConfigPanel 的配置展示（配置展示由面板内嵌），无 vscode 终端特殊处理
import styled from 'styled-components';
import { Button, Input, Select } from 'antd';
import { FolderOpenOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import type { TerminalInfo } from '../../../../../../../shared/types/codeCli';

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
  // info 启动副指令草稿值（受控，由父级持有）
  parameters?: string;
  // info 启动副指令草稿变更回调
  onChangeParameters?: (value: string) => void;
  // info 启动回调
  onLaunch: () => void;
  // info 启动中
  launching: boolean;
  // info 工具是否已安装（未安装时禁用启动，引导先安装）
  installed?: boolean;
}

// info 表单区域容器
const FormSection = styled.div`
  margin-bottom: 16px;
`;

// info 字段标签
const FieldLabel = styled.div`
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 目录输入 + 选择按钮行
const DirectoryRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 终端下拉（占满整行，显式 string 泛型保持 onChange 推断）
const StyledSelect = styled(Select<string>)`
  width: 100%;
`;

/** 编码 CLI 启动对话框 */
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
}: LaunchDialogProps) {
  // info 是否可启动（需已选择工作目录 + 工具已安装；未安装需先完成安装）
  const canLaunch = !!directory && installed;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`启动 ${toolName}`}
      mask={{ closable: false }}
      getContainer={() => getAiWindowContainer()}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={launching}>
          取消
        </Button>,
        <Button
          key="launch"
          type="primary"
          onClick={onLaunch}
          loading={launching}
          disabled={!canLaunch}
          title={!installed ? '请先安装该 CLI 工具后再启动' : undefined}
        >
          {installed ? '启动' : '未安装'}
        </Button>,
      ]}
    >
      <FormSection>
        <FieldLabel>工作目录</FieldLabel>
        <DirectoryRow>
          <Input value={directory ?? ''} placeholder="请选择 CLI 工作目录" readOnly />
          {/* info 选择目录按钮（调系统文件夹对话框） */}
          <Button icon={<FolderOpenOutlined />} onClick={onSelectFolder}>
            选择目录
          </Button>
        </DirectoryRow>
      </FormSection>
      <FormSection>
        <FieldLabel>启动参数（可选）</FieldLabel>
        {/* info 启动副指令输入（追加在启动命令后，如 --auto；启动成功后写回工具配置） */}
        <Input
          value={parameters ?? ''}
          placeholder="例如：--auto"
          onChange={(event) => onChangeParameters?.(event.target.value)}
          disabled={launching}
        />
      </FormSection>
      {terminals.length > 0 && (
        <FormSection>
          <FieldLabel>终端</FieldLabel>
          {/* info 终端选择下拉（默认推荐终端已自动选中） */}
          <StyledSelect
            value={selectedTerminal}
            onChange={(value: string) => onSelectTerminal(value)}
            options={terminals.map((terminal) => ({ label: terminal.name, value: terminal.id }))}
          />
        </FormSection>
      )}
      {models && models.length > 0 && (
        <FormSection>
          <FieldLabel>本次启动模型</FieldLabel>
          {/* info 本次启动模型选择下拉（来源：当前 Provider 配置的主模型 + 备用模型） */}
          <StyledSelect
            value={selectedModelId ?? undefined}
            onChange={(value: string) => onSelectModel?.(value)}
            options={models.map((model) => ({ label: model.name, value: model.id }))}
            placeholder="使用默认模型"
          />
        </FormSection>
      )}
    </Modal>
  );
}
