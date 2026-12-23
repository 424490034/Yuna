// info raw 配置文件多文件编辑器（读取磁盘受管文件 → monaco 编辑 → 原样写回）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Alert, Button, Empty, Spin, Tabs, Tooltip } from 'antd';
import { FormatPainterOutlined, ReloadOutlined } from '@ant-design/icons';
import { FontSize } from '../../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { codeCliTheme } from '../codeCliTheme';
import { useI18n } from '../../../../i18n';
import {
  useReadCodeCliConfigFiles,
  useWriteCodeCliConfigFile,
} from '../../../../apis/codeCli';
import { SettingsOverlayDrawer } from '../../SettingsOverlayShells';
import { CodeEditor } from './CodeEditor';

// info raw 文件草稿（编辑中的内容）
interface RawFileDraft {
  // info 目标路径
  target: string;
  // info 展示标签
  label: string;
  // info Monaco 语言
  language: string;
  // info 文件内容
  content: string;
}

// info 文件扩展名 → Monaco 语言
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
  // info 弹窗挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}

// info 编辑器容器
const EditorWrapper = styled.div`
  min-height: 280px;
`;

// info 文件路径提示
const PathHint = styled.div`
  margin-bottom: 8px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  font-family: ${codeCliTheme.fontMono};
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

// info raw 配置文件多文件编辑器
export function RawConfigEditor({
  open,
  onClose,
  toolId,
  toolName,
  containerEl,
}: RawConfigEditorProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 读取磁盘配置文件 hook
  const [, readFiles] = useReadCodeCliConfigFiles();
  // info 写回磁盘 hook（raw 原样落盘）
  const [writeRes, writeConfig] = useWriteCodeCliConfigFile();
  // info 文件草稿表（target → 内容）
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // info 当前激活的 target
  const [activeTarget, setActiveTarget] = useState<string>('');
  // info 错误提示
  const [error, setError] = useState('');
  // info 已加载标记（避免重复拉取）
  const [loaded, setLoaded] = useState(false);
  // info 最新读取函数引用（effect/回调内经 ref 读取，避免函数身份变化触发重复拉取）
  const readFilesRef = useRef(readFiles);
  readFilesRef.current = readFiles;

  // info 拉取磁盘文件（打开初始化与手动重载共用；完成后重置草稿与激活 tab）
  const fetchFiles = useCallback(() => {
    setError('');
    setLoaded(false);
    // info 读取受管配置文件列表
    void readFilesRef.current({ data: { toolId } }).then((res) => {
      // info 后端返回文件条目集合
      const entries = res.data?.data?.files ?? [];
      // info target → 内容映射（content 为 null 的跳过）
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry.content !== null) next[entry.target] = entry.content;
      }
      setDrafts(next);
      setLoaded(true);
      setActiveTarget(entries[0]?.target ?? '');
    });
  }, [toolId]);

  // info 打开时拉取磁盘文件
  useEffect(() => {
    if (!open) return;
    fetchFiles();
  }, [open, fetchFiles]);

  // info 文件草稿列表（按 target 稳定排序，含语言/标签推断）
  const files = useMemo<RawFileDraft[]>(() => {
    // info 按字典序排序的 target 列表
    const targets = Object.keys(drafts).sort();
    return targets.map((target) => {
      // info 扩展名（小写）
      const dot = target.lastIndexOf('.');
      const ext = dot >= 0 ? target.slice(dot).toLowerCase() : '';
      // info 基本名（最后一段）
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
    // info 当前激活的文件草稿
    const active = files.find((file) => file.target === activeTarget);
    if (!active || active.language !== 'json') return;
    try {
      updateFile(active.target, JSON.stringify(JSON.parse(active.content), null, 2));
    } catch {
      setError(t('settings.codeCli.dialog.rawEditor.invalidJsonFormat'));
    }
  }, [files, activeTarget, updateFile, t]);

  // info 保存全部文件（raw 原样写回，仅受管目标路径）
  const handleSave = useCallback(async () => {
    // info 待写回的文件条目列表
    const nextFiles = Object.entries(drafts).map(([target, content]) => ({ target, content }));
    if (nextFiles.length === 0) {
      setError(t('settings.codeCli.dialog.rawEditor.noFilesToSave'));
      return;
    }
    // info 写入磁盘
    const res = await writeConfig({
      data: { toolId, rawWrite: true, files: nextFiles },
    });
    if (res.data?.data?.success) {
      onClose();
    } else {
      setError(res.data?.data?.message ?? t('settings.codeCli.dialog.rawEditor.saveFailed'));
    }
  }, [drafts, toolId, writeConfig, onClose, t]);

  // info 重新加载磁盘内容（丢弃未保存修改，复用统一拉取逻辑）
  const handleReload = fetchFiles;

  return (
    <SettingsOverlayDrawer
      open={open}
      onClose={onClose}
      title={t('settings.codeCli.dialog.rawEditor.title', { tool: toolName })}
      width={720}
      maskClosable={false}
      getContainer={containerEl ?? undefined}
      footer={
        <div className="ref-builtin-tool-actions">
          <Button icon={<ReloadOutlined />} onClick={handleReload}>
            {t('settings.codeCli.dialog.rawEditor.reload')}
          </Button>
          <Button onClick={onClose}>{t('settings.codeCli.panel.cancelText')}</Button>
          <Button type="primary" loading={writeRes.loading} onClick={handleSave}>
            {t('settings.codeCli.dialog.save')}
          </Button>
        </div>
      }
    >
      <Toolbar>
        {files.find((file) => file.target === activeTarget)?.language === 'json' && (
          <Tooltip title={t('settings.codeCli.dialog.rawEditor.formatTitle')}>
            <Button size="small" icon={<FormatPainterOutlined />} onClick={handleFormat}>
              {t('settings.codeCli.dialog.rawEditor.format')}
            </Button>
          </Tooltip>
        )}
      </Toolbar>
      {!loaded ? (
        <EditorWrapper>
          <Spin />
        </EditorWrapper>
      ) : files.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={t('settings.codeCli.dialog.rawEditor.noFilesFound')}
        />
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
      {error && <ErrorAlert type="error" showIcon message={error} />}
    </SettingsOverlayDrawer>
  );
}
