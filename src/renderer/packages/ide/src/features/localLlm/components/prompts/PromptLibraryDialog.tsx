/**
 * 提示词库窗口：列出、编辑、删除提示词；导入 / 导出 JSON；支持 {{字段}}。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal } from 'antd';
import type { SavedPrompt } from '../../../../../../../../shared/localLlm/prompts';
import { promptFields } from '../../../../../../../../shared/localLlm/prompts';
import { localLlmApi } from '../../apis/localLlmApi';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { Layout, List, ListItem, Form, Field, Row, Hint } from './promptLibraryDialogStyled';

// 窗口属性
interface PromptLibraryDialogProps {
  open: boolean;
  onClose: () => void;
}

// 提示词库窗口
export function PromptLibraryDialog(props: PromptLibraryDialogProps): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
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
      setMessage(t('llm.已保存'));
    } catch {
      setMessage(t('llm.保存失败（标题与正文不能为空）'));
    } finally {
      setBusy(false);
    }
  }, [busy, selectedId, t, text, title]);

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
      setMessage(t('llm.删除失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, selectedId, t]);

  // 导入
  const doImport = useCallback(async () => {
    if (busy || !importText.trim()) return;
    setBusy(true);
    try {
      const result = await localLlmApi.promptsImport(importText);
      setList(result.list);
      setMessage(t('llm.已导入 {{p0}} 条，跳过 {{p1}} 条', { p0: result.added, p1: result.skipped }));
    } catch {
      setMessage(t('llm.导入失败：不是有效的提示词 JSON'));
    } finally {
      setBusy(false);
    }
  }, [busy, importText, t]);

  // 导出
  const doExport = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await localLlmApi.promptsExport();
      setExportText(result.json);
      setMessage(t('llm.已导出 {{p0}} 条', { p0: result.count }));
    } catch {
      setMessage(t('llm.导出失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, t]);

  const fields = promptFields(text);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.提示词库')}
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
            {t('llm.新建提示词')}
          </Button>
          {list.map((prompt) => (
            <ListItem
              key={prompt.id}
              type="button"
              $active={prompt.id === selectedId}
              onClick={() => select(prompt)}
            >
              <span>{prompt.title}</span>
              <span>{t('llm.使用 {{p0}} 次', { p0: prompt.uses })}</span>
            </ListItem>
          ))}
        </List>
        <Form>
          <Field>
            <span>{t('llm.标题')}</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          <Field>
            <span>{t('llm.正文（用 {{字段}} 或 {{字段|默认值}} 留空，如 {{input}}')}</span>
            <Input.TextArea rows={6} value={text} onChange={(event) => setText(event.target.value)} />
          </Field>
          {fields.length > 0 ? (
            <Hint>{t('llm.字段：{{p0}}', { p0: fields.map((f) => f.name).join(', ') })}</Hint>
          ) : null}
          <Row>
            <Button type="primary" loading={busy} disabled={busy} onClick={() => void save()}>
              {t('llm.保存')}
            </Button>
            <Button danger disabled={busy || !selectedId} onClick={() => void remove()}>
              {t('llm.删除')}
            </Button>
            <Button loading={busy} disabled={busy} onClick={() => void doExport()}>
              {t('llm.导出 JSON')}
            </Button>
          </Row>
          {message ? <Hint>{message}</Hint> : null}
          <Field>
            <span>{t('llm.导入 JSON（粘贴后点“导入”）')}</span>
            <Input.TextArea rows={2} value={importText} onChange={(event) => setImportText(event.target.value)} />
          </Field>
          <Button loading={busy} disabled={busy || !importText.trim()} onClick={() => void doImport()}>
            {t('llm.导入')}
          </Button>
          {exportText ? (
            <Input.TextArea rows={3} readOnly value={exportText} aria-label={t('llm.导出的提示词 JSON')} />
          ) : null}
        </Form>
      </Layout>
    </Modal>
  );
}
