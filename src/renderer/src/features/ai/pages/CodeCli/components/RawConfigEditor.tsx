// info raw 配置文件多文件编辑器（读取磁盘受管文件 → monaco 编辑 → 原样写回）
import { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Alert, Button, Empty, Spin, Tabs, Tooltip } from 'antd';
import { FormatPainterOutlined, ReloadOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import {
  useReadCodeCliConfigFiles,
  useWriteCodeCliConfig,
} from '../../../../../apis/aiRuntime/codeCli';
import { CodeEditor } from './CodeEditor';

// info raw 文件草稿（编辑中的内容）
interface RawFileDraft {
  target: string;
  label: string;
  language: string;
  content: string;
}

// info 文件 target → 展示标签/语言
const FILE_LANGUAGE_BY_EXT: Record<string, string> = {
  '.json': 'json',
  '.toml': 'plaintext',
  '.env': 'plaintext',
  '.ini': 'plaintext',
};

// info raw 编辑器接口
export interface RawConfigEditorProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 工具 id
  toolId: string;
  // info 工具名称
  toolName: string;
}

// info 编辑器容器
const EditorWrapper = styled.div`
  min-height: 280px;
`;

// info 文件路径提示
const PathHint = styled.div`
  margin-bottom: 8px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  font-family: monospace;
  word-break: break-all;
`;

// info 工具栏
const Toolbar = styled.div`
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
`;

// info 错误提示容器
const ErrorAlert = styled(Alert)`
  margin-top: 12px;
`;

/** raw 配置文件多文件编辑器 */
export function RawConfigEditor({ open, onClose, toolId, toolName }: RawConfigEditorProps) {
  // info 读取磁盘配置文件
  const [, readFiles] = useReadCodeCliConfigFiles();
  // info 写回磁盘（raw 原样落盘）
  const [writeRes, writeConfig] = useWriteCodeCliConfig();
  // info 文件草稿表（target → 内容）
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // info 当前激活的 target
  const [activeTarget, setActiveTarget] = useState<string>('');
  // info 错误提示
  const [error, setError] = useState('');
  // info 已加载标记（避免重复拉取）
  const [loaded, setLoaded] = useState(false);

  // info 打开时拉取磁盘文件
  useEffect(() => {
    if (!open) return;
    setError('');
    setLoaded(false);
    setActiveTarget('');
    void readFiles({ data: { toolId } }).then((res) => {
      const entries = res.data?.data?.files ?? [];
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry.content !== null) next[entry.target] = entry.content;
      }
      setDrafts(next);
      setLoaded(true);
      setActiveTarget(entries[0]?.target ?? '');
    });
  }, [open, toolId]); // eslint-disable-line react-hooks/exhaustive-deps

  // info 文件草稿列表（按 target 稳定排序，含语言/标签推断）
  const files = useMemo<RawFileDraft[]>(() => {
    const targets = Object.keys(drafts).sort();
    return targets.map((target) => {
      const dot = target.lastIndexOf('.');
      const ext = dot >= 0 ? target.slice(dot).toLowerCase() : '';
      const basename = target.split(/[/\\]/).pop() ?? target;
      return {
        target,
        label: basename,
        language: FILE_LANGUAGE_BY_EXT[ext] ?? 'plaintext',
        content: drafts[target],
      };
    });
  }, [drafts]);

  // info 更新指定文件内容
  const updateFile = useCallback((target: string, content: string) => {
    setDrafts((prev) => ({ ...prev, [target]: content }));
    setError('');
  }, []);

  // info 格式化当前 JSON 文件（parse 校验 + 2 空格重排）
  const handleFormat = useCallback(() => {
    const active = files.find((file) => file.target === activeTarget);
    if (!active || active.language !== 'json') return;
    try {
      updateFile(active.target, JSON.stringify(JSON.parse(active.content), null, 2));
    } catch {
      setError('JSON 格式不合法，无法格式化');
    }
  }, [files, activeTarget, updateFile]);

  // info 保存全部文件（raw 原样写回，仅受管目标路径）
  const handleSave = useCallback(async () => {
    const nextFiles = Object.entries(drafts).map(([target, content]) => ({ target, content }));
    if (nextFiles.length === 0) {
      setError('没有可保存的配置文件');
      return;
    }
    const res = await writeConfig({ data: { toolId, rawWrite: true, files: nextFiles } });
    if (res.data?.data?.success) {
      onClose();
    } else {
      setError(res.data?.data?.message ?? '保存失败');
    }
  }, [drafts, toolId, writeConfig, onClose]);

  // info 重新加载磁盘内容（丢弃未保存修改）
  const handleReload = useCallback(() => {
    setError('');
    setLoaded(false);
    void readFiles({ data: { toolId } }).then((res) => {
      const entries = res.data?.data?.files ?? [];
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry.content !== null) next[entry.target] = entry.content;
      }
      setDrafts(next);
      setLoaded(true);
      setActiveTarget(entries[0]?.target ?? '');
    });
  }, [toolId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`编辑 ${toolName} 配置文件`}
      width={720}
      mask={{ closable: false }}
      zIndex={1005}
      getContainer={() => getAiWindowContainer()}
      footer={[
        <Button key="reload" icon={<ReloadOutlined />} onClick={handleReload}>
          重新加载
        </Button>,
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="save" type="primary" loading={writeRes.loading} onClick={handleSave}>
          保存
        </Button>,
      ]}
    >
      <Toolbar>
        {files.find((file) => file.target === activeTarget)?.language === 'json' && (
          <Tooltip title="格式化 JSON">
            <Button size="small" icon={<FormatPainterOutlined />} onClick={handleFormat}>
              格式化
            </Button>
          </Tooltip>
        )}
      </Toolbar>
      {!loaded ? (
        <EditorWrapper>
          <Spin />
        </EditorWrapper>
      ) : files.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到受管配置文件" />
      ) : (
        <Tabs
          activeKey={activeTarget}
          onChange={setActiveTarget}
          items={files.map((file) => ({
            key: file.target,
            label: file.label,
            children: (
              <EditorWrapper>
                <PathHint>{file.target}</PathHint>
                <CodeEditor
                  value={file.content}
                  onChange={(content) => updateFile(file.target, content)}
                  language={file.language}
                />
              </EditorWrapper>
            ),
          }))}
        />
      )}
      {error && <ErrorAlert type="error" showIcon title={error} />}
    </Modal>
  );
}
