// info 内置 MCP Server 全局设置弹窗
// info 配置 filesystem 允许目录、fetch 超时、memory 图谱路径等参数

import React, { useCallback, useEffect, useMemo } from 'react';
import { Form, Input, InputNumber, Button, Divider, Tag, message } from 'antd';
import { Modal } from '../../../../../components/Modal';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useMcpBuiltinSettings,
  useMcpUpdateBuiltinSetting,
} from '../../../../../apis/aiRuntime/mcp';

// info 内容容器
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 可滚动表单区域（最大高度400px，超出滚动）
const ScrollableFormBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 底部固定按钮
const FooterActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid ${Color.BorderColorTwo};
  flex-shrink: 0;
`;

// info 区块标题
const SectionTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 提示文本
const HintText = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  line-height: 1.6;
`;

// info 表单字段值
interface BuiltinSettingsFormValues {
  // info filesystem 允许目录(逗号分隔)
  filesystemRoots: string;
  // info fetch 超时
  fetchTimeoutMs: number;
  // info fetch 最大内容长度(KB)
  fetchMaxContentKB: number;
  // info memory 图谱文件路径
  memoryGraphFilePath: string;
}

// info 组件 Props
interface BuiltinSettingsModalProps {
  // info 是否打开
  open: boolean;
  // info 关闭回调
  onClose: () => void;
}

// info 内置 server 全局设置弹窗
export const BuiltinSettingsModal: React.FC<BuiltinSettingsModalProps> = ({ open, onClose }) => {
  const [form] = Form.useForm<BuiltinSettingsFormValues>();
  const [settingsResult, settingsRefresh] = useMcpBuiltinSettings();
  const [updateResult, updateSetting] = useMcpUpdateBuiltinSetting();
  // info 提交中状态
  const loading = Boolean(updateResult?.loading);

  // info 当前设置数据
  const settings = useMemo(() => {
    const data = settingsResult?.data?.data as
      | {
          filesystem?: { allowedRoots?: string[] };
          fetch?: { timeoutMs?: number; maxContentLength?: number };
          memory?: { graphFilePath?: string };
        }
      | undefined;
    return data;
  }, [settingsResult]);

  // info 设置变更时回填表单
  useEffect(() => {
    if (open && settings) {
      form.setFieldsValue({
        filesystemRoots: (settings.filesystem?.allowedRoots || []).join('\n'),
        fetchTimeoutMs: settings.fetch?.timeoutMs ?? 30000,
        fetchMaxContentKB: Math.floor((settings.fetch?.maxContentLength ?? 5242880) / 1024),
        memoryGraphFilePath: settings.memory?.graphFilePath ?? '',
      });
    }
  }, [open, settings, form]);

  // info 提交保存
  const handleFinish = useCallback(async (values: BuiltinSettingsFormValues) => {
    const roots = values.filesystemRoots
      .split('\n')
      .map((r) => r.trim())
      .filter(Boolean);
    await updateSetting({
      data: {
        patch: {
          filesystem: { allowedRoots: roots },
          fetch: {
            timeoutMs: values.fetchTimeoutMs,
            maxContentLength: values.fetchMaxContentKB * 1024,
          },
          memory: { graphFilePath: values.memoryGraphFilePath.trim() },
        },
      },
    });
    message.success('设置已保存,重启应用后生效');
    settingsRefresh();
    onClose();
  }, [updateSetting, settingsRefresh, onClose]);

  return (
    <Modal title="内置 MCP 设置" open={open} onCancel={onClose} footer={false} width={560}>
      <ContentWrapper>
        <HintText>
          内置 server(filesystem / fetch / memory / sequentialthinking)开箱即用,不可删除。
          以下参数修改后<Tag color="orange" style={{ margin: '0 4px' }}>需重启生效</Tag>。
        </HintText>
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          <ScrollableFormBody>
            <SectionTitle>文件系统 (filesystem)</SectionTitle>
            <Form.Item
              name="filesystemRoots"
              label="允许访问的目录(每行一个路径)"
              tooltip="空则使用默认值(用户文档目录)"
            >
              <Input.TextArea rows={3} placeholder="/Users/xxx/Documents" />
            </Form.Item>

            <Divider />

            <SectionTitle>网页抓取 (fetch)</SectionTitle>
            <Form.Item name="fetchTimeoutMs" label="请求超时(毫秒)">
              <InputNumber min={5000} max={120000} step={1000} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="fetchMaxContentKB" label="最大内容长度(KB)">
              <InputNumber min={100} max={51200} step={100} style={{ width: '100%' }} />
            </Form.Item>

            <Divider />

            <SectionTitle>记忆 (memory)</SectionTitle>
            <Form.Item
              name="memoryGraphFilePath"
              label="知识图谱文件路径"
              tooltip="空则使用默认路径(程序数据目录)"
            >
              <Input placeholder="留空使用默认路径" />
            </Form.Item>
          </ScrollableFormBody>

          <FooterActions>
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" htmlType="submit" loading={loading}>
              保存
            </Button>
          </FooterActions>
        </Form>
      </ContentWrapper>
    </Modal>
  );
};

