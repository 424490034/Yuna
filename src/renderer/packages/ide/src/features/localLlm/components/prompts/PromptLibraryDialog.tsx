/**
 * 提示词库窗口：列出、编辑、删除提示词；导入 / 导出 JSON；支持 {{字段}}。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal } from 'antd';
import styled from 'styled-components';
import type { SavedPrompt } from '../../../../../../../../shared/localLlm/prompts';
import { promptFields } from '../../../../../../../../shared/localLlm/prompts';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';

// 布局
const Layout = styled.div`
  display: flex;
  gap: 12px;
  min-height: 320px;
`;

// 左列表
const List = styled.div`
  width: 200px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 420px;
  overflow-y: auto;
`;

// 列表项
const ListItem = styled.button<{ $active: boolean }>`
  border: none;
  text-align: left;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: var(--void-radius-sm);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textPrimary)};
  font-size: var(--void-font-size-xs);
  display: flex;
  flex-direction: column;
`;

// 右侧表单
const Form = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 窗口属性
interface PromptLibraryDialogProps {
  open: boolean;
  onClose: () => void;
}

// 提示词库窗口
export function PromptLibraryDialog(props: PromptLibraryDialogProps): ReactElement {
  // 列表
  const [list, setList] = useState<SavedPrompt[]>([]);
  // 选中 id
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 标题
  const [title, setTitle] = useState('');
  // 正文
  const [text, setText] = useState('');
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 导入文本
  const [importText, setImportText] = useState('');
  // 导出文本
  const [exportText, setExportText] = useState('');

  // 读取列表
  const refresh = useCallback(async () => {
    try {
      setList(await localLlmApi.promptsList());
    } catch {
      setList([]);
    }
  }, []);

  // 打开时读取
  useEffect(() => {
    if (!props.open) return;
    setSelectedId(null);
    setTitle('');
    setText('');
    setMessage(null);
    setExportText('');
    setImportText('');
    void refresh();
  }, [props.open, refresh]);

  // 选中一条
  const select = useCallback(
    (prompt: SavedPrompt) => {
      setSelectedId(prompt.id);
      setTitle(prompt.title);
      setText(prompt.text);
      setMessage(null);
    },
    [],
  );

  // 保存
  const save = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await localLlmApi.promptsSave({
        ...(selectedId ? { id: selectedId } : {}),
        title,
        text,
      });
      setList(next);
      const saved = next.find((p) => p.title === title.trim());
      if (saved) setSelectedId(saved.id);
      setMessage('已保存');
    } catch {
      setMessage('保存失败（标题与正文不能为空）');
    } finally {
      setBusy(false);
    }
  }, [busy, selectedId, text, title]);

  // 删除
  const remove = useCallback(async () => {
    if (busy || !selectedId) return;
    setBusy(true);
    try {
      setList(await localLlmApi.promptsDelete(selectedId));
      setSelectedId(null);
      setTitle('');
      setText('');
    } catch {
      setMessage('删除失败');
    } finally {
      setBusy(false);
    }
  }, [busy, selectedId]);

  // 导入
  const doImport = useCallback(async () => {
    if (busy || !importText.trim()) return;
    setBusy(true);
    try {
      const result = await localLlmApi.promptsImport(importText);
      setList(result.list);
      setMessage(`已导入 ${result.added} 条，跳过 ${result.skipped} 条`);
    } catch {
      setMessage('导入失败：不是有效的提示词 JSON');
    } finally {
      setBusy(false);
    }
  }, [busy, importText]);

  // 导出
  const doExport = useCallback(async () => {
    try {
      const result = await localLlmApi.promptsExport();
      setExportText(result.json);
      setMessage(`已导出 ${result.count} 条`);
    } catch {
      setMessage('导出失败');
    }
  }, []);

  const fields = promptFields(text);

  return (
    <Modal
      open={props.open}
      title="提示词库"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Layout>
        <List>
          <Button
            size="small"
            onClick={() => {
              setSelectedId(null);
              setTitle('');
              setText('');
            }}
          >
            新建提示词
          </Button>
          {list.map((prompt) => (
            <ListItem
              key={prompt.id}
              type="button"
              $active={prompt.id === selectedId}
              onClick={() => select(prompt)}
            >
              <span>{prompt.title}</span>
              <span>使用 {prompt.uses} 次</span>
            </ListItem>
          ))}
        </List>
        <Form>
          <Field>
            <span>标题</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          <Field>
            <span>正文（用 {'{{字段}}'} 或 {'{{字段|默认值}}'} 留空，如 {'{{input}}'}</span>
            <Input.TextArea rows={6} value={text} onChange={(event) => setText(event.target.value)} />
          </Field>
          {fields.length > 0 ? <Hint>字段：{fields.map((f) => f.name).join(', ')}</Hint> : null}
          <Row>
            <Button type="primary" loading={busy} disabled={busy} onClick={() => void save()}>
              保存
            </Button>
            <Button danger disabled={busy || !selectedId} onClick={() => void remove()}>
              删除
            </Button>
            <Button loading={busy} disabled={busy} onClick={() => void doExport()}>
              导出 JSON
            </Button>
          </Row>
          {message ? <Hint>{message}</Hint> : null}
          <Field>
            <span>导入 JSON（粘贴后点“导入”）</span>
            <Input.TextArea rows={2} value={importText} onChange={(event) => setImportText(event.target.value)} />
          </Field>
          <Button loading={busy} disabled={busy || !importText.trim()} onClick={() => void doImport()}>
            导入
          </Button>
          {exportText ? (
            <Input.TextArea rows={3} readOnly value={exportText} aria-label="导出的提示词 JSON" />
          ) : null}
        </Form>
      </Layout>
    </Modal>
  );
}
