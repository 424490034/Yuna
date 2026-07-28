// info 编码 CLI 启动对话框
import React, { useState, useCallback, useEffect } from 'react';
import styled from 'styled-components';
import { Modal, Select, Input, Button, message, Space } from 'antd';
import { FolderOpenOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useGetAvailableTerminals,
  useLaunchCodeCliTool,
  type CliToolConfig,
  type TerminalInfo,
} from '../../../../../apis/aiRuntime/codeCli';

const Row = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  &:not(:last-child) {
    border-bottom: 1px solid ${Color.BorderColorTwo};
  }
`;

const Label = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  min-width: 80px;
`;

const DirInput = styled(Input)`
  flex: 1;
  margin-left: 12px;
`;

interface LaunchDialogProps {
  tool: CliToolConfig;
  open: boolean;
  onClose: () => void;
}

/** 编码 CLI 启动对话框 */
export const LaunchDialog: React.FC<LaunchDialogProps> = ({ tool, open, onClose }) => {
  const [{ data: terminalsData }] = useGetAvailableTerminals();
  const [, launchTool] = useLaunchCodeCliTool();

  const [directory, setDirectory] = useState('');
  const [selectedTerminal, setSelectedTerminal] = useState('cmd');
  const [terminals, setTerminals] = useState<TerminalInfo[]>([]);
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    if (terminalsData?.data?.terminals) {
      setTerminals(terminalsData.data.terminals);
      if (terminalsData.data.terminals.length > 0) {
        setSelectedTerminal(terminalsData.data.terminals[0].id);
      }
    }
  }, [terminalsData]);

  // 默认打开用户目录
  useEffect(() => {
    if (open && !directory) {
      // 使用 Electron 原生 dialog 选择文件夹不可行（nodeServer 上下文）
      // 默认使用用户目录
      setDirectory('');
    }
  }, [open, directory]);

  const handleSelectFolder = useCallback(async () => {
    // 通过 nodeServer 打开文件夹选择器
    // 简单方案：让用户手动输入
    message.info('请手动输入工作目录路径');
  }, []);

  const handleLaunch = useCallback(async () => {
    if (!directory.trim()) {
      message.warning('请输入工作目录');
      return;
    }

    setLaunching(true);
    try {
      const result = await launchTool({
        data: {
          toolId: tool.id,
          executable: tool.id,
          directory: directory.trim(),
          terminal: selectedTerminal,
          parameters: tool.parameters,
          providerId: tool.providerId,
          modelId: tool.modelId,
        },
      });
      if (result?.data?.data?.success) {
        message.success(`${tool.name} 已启动`);
        onClose();
      } else {
        message.error(result?.data?.data?.message || '启动失败');
      }
    } catch {
      message.error('启动失败，请检查工具是否已安装');
    } finally {
      setLaunching(false);
    }
  }, [directory, selectedTerminal, tool, launchTool, onClose]);

  return (
    <Modal
      title={`启动 ${tool.name}`}
      open={open}
      onCancel={onClose}
      footer={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            onClick={handleLaunch}
            loading={launching}
          >
            启动
          </Button>
        </Space>
      }
      destroyOnClose
      getContainer={document.getElementById('root') || document.body}
    >
      <Row>
        <Label>工作目录</Label>
        <DirInput
          placeholder="例如：D:\\projects\\my-app"
          value={directory}
          onChange={(e) => setDirectory(e.target.value)}
          suffix={
            <FolderOpenOutlined
              style={{ cursor: 'pointer', color: Color.TextSecondary }}
              onClick={handleSelectFolder}
            />
          }
        />
      </Row>
      <Row>
        <Label>终端</Label>
        <Select
          value={selectedTerminal}
          onChange={setSelectedTerminal}
          style={{ width: 200, marginLeft: 12 }}
          options={terminals.map((t) => ({ label: t.name, value: t.id }))}
        />
      </Row>
      {tool.parameters && (
        <Row>
          <Label>参数</Label>
          <span style={{ marginLeft: 12, fontSize: FontSize.Small, color: Color.TextSecondary }}>
            {tool.parameters}
          </span>
        </Row>
      )}
    </Modal>
  );
};