/**
 * 文档文件夹（RAG）页：添加文件夹、索引状态、设置与搜索测试。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select, Switch } from 'antd';
import styled from 'styled-components';
import type {
  RagFolder,
  RagHit,
  RagSettings,
} from '../../../../../../../../shared/localLlm/rag';
import { DEFAULT_RAG_SETTINGS } from '../../../../../../../../shared/localLlm/rag';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';

// 页面
const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px;
`;

// 居中列
const Column = styled.div`
  max-width: 820px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 标题
const Title = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 卡片
const Card = styled.section`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.panel};
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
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

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 文件夹行
const FolderRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px solid ${theme.borderSoft};
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
`;

// 命中文本
const HitText = styled.div`
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
  max-height: 160px;
  overflow-y: auto;
`;

// 文档页
export function RagWorkspace(): ReactElement {
  // 文件夹
  const [folders, setFolders] = useState<RagFolder[]>([]);
  // 设置
  const [settings, setSettings] = useState<RagSettings>(DEFAULT_RAG_SETTINGS);
  // 模型选项
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  // 新文件夹路径
  const [folderPath, setFolderPath] = useState('');
  // 搜索词
  const [query, setQuery] = useState('');
  // 搜索结果
  const [hits, setHits] = useState<RagHit[] | null>(null);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);

  // 读取文件夹列表
  const refresh = useCallback(async () => {
    try {
      setFolders(await localLlmApi.ragList());
    } catch {
      setMessage('无法读取文档文件夹');
    }
  }, []);

  // 打开时读取
  useEffect(() => {
    void refresh();
    void localLlmApi
      .ragSettingsGet()
      .then(setSettings)
      .catch(() => undefined);
    void localLlmApi
      .adventureModels()
      .then((items) => setModels(items.map((item) => ({ id: item.id, name: item.name }))))
      .catch(() => undefined);
  }, [refresh]);

  // 有文件夹在索引时轮询
  useEffect(() => {
    if (!folders.some((folder) => folder.state === 'indexing')) return;
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [folders, refresh]);

  // 添加文件夹
  const addFolder = useCallback(async () => {
    if (busy || !folderPath.trim()) return;
    setBusy(true);
    try {
      const result = await localLlmApi.ragAdd(folderPath.trim());
      setMessage(result.ok ? '已添加文件夹，开始索引' : result.error);
      if (result.ok) setFolderPath('');
      await refresh();
    } catch {
      setMessage('添加文件夹失败');
    } finally {
      setBusy(false);
    }
  }, [busy, folderPath, refresh]);

  // 重建索引
  const reindex = useCallback(
    async (id: string, full: boolean) => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.ragReindex(id, full);
        await refresh();
      } catch {
        setMessage('重建索引失败');
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh],
  );

  // 移除文件夹
  const remove = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.ragRemove(id);
        await refresh();
      } catch {
        setMessage('移除失败');
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh],
  );

  // 保存设置
  const saveSettings = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setSettings(await localLlmApi.ragSettingsSave(settings));
      setMessage('RAG 设置已保存');
    } catch {
      setMessage('保存失败');
    } finally {
      setBusy(false);
    }
  }, [busy, settings]);

  // 搜索测试
  const search = useCallback(async () => {
    if (busy || !query.trim()) return;
    setBusy(true);
    try {
      const result = await localLlmApi.ragSearch(
        folders.map((folder) => folder.id),
        query.trim(),
      );
      if (result.ok) {
        setHits(result.hits);
        setMessage(`命中 ${result.hits.length} 段`);
      } else {
        setMessage(result.error);
      }
    } catch {
      setMessage('搜索失败');
    } finally {
      setBusy(false);
    }
  }, [busy, folders, query]);

  return (
    <Wrap>
      <Column>
        <Title>文档</Title>
        <Hint>把笔记、PDF、代码所在文件夹加入索引；需要先在下面选择嵌入模型（专用嵌入 GGUF）。</Hint>
        {message ? <Hint>{message}</Hint> : null}
        <Card>
          <strong>文档文件夹（{folders.length}）</strong>
          <Row>
            <Input
              value={folderPath}
              placeholder="文件夹绝对路径，例如 D:\\notes"
              onChange={(event) => setFolderPath(event.target.value)}
            />
            <Button size="small" type="primary" loading={busy} disabled={busy || !folderPath.trim()} onClick={() => void addFolder()}>
              添加
            </Button>
          </Row>
          {folders.length === 0 ? <Hint>还没有文件夹。</Hint> : null}
          {folders.map((folder) => (
            <FolderRow key={folder.id}>
              <span>
                <strong>{folder.name}</strong> · {folder.files} 个文件 · {folder.chunks} 块 · {folder.skipped} 跳过
              </span>
              <Hint>
                {folder.state === 'indexing'
                  ? `索引中 ${folder.progress?.done ?? 0}/${folder.progress?.total ?? 0}`
                  : folder.error
                    ? `错误：${folder.error}`
                    : `${folder.model ?? '未建索引'}${folder.indexedAt ? ` · ${new Date(folder.indexedAt).toLocaleTimeString()}` : ''}`}
              </Hint>
              <Button size="small" loading={busy} disabled={busy} onClick={() => void reindex(folder.id, false)}>
                更新索引
              </Button>
              <Button size="small" loading={busy} disabled={busy} onClick={() => void reindex(folder.id, true)}>
                完全重建
              </Button>
              <Button size="small" danger loading={busy} disabled={busy} onClick={() => void remove(folder.id)}>
                移除
              </Button>
            </FolderRow>
          ))}
        </Card>
        <Card>
          <strong>设置</strong>
          <Field>
            <span>嵌入模型</span>
            <Select
              value={settings.embeddingModelId ?? undefined}
              placeholder="选择一个嵌入模型"
              options={models.map((model) => ({ value: model.id, label: model.name }))}
              onChange={(value: string) => setSettings((p) => ({ ...p, embeddingModelId: value }))}
            />
          </Field>
          <Field>
            <span>嵌入模型 GPU 层数（0 = 仅 CPU）</span>
            <InputNumber
              min={0}
              max={999}
              value={settings.gpuLayers}
              onChange={(value) => setSettings((p) => ({ ...p, gpuLayers: typeof value === 'number' ? value : p.gpuLayers }))}
            />
          </Field>
          <Field>
            <span>每次检索的块数（topK）</span>
            <InputNumber
              min={1}
              max={30}
              value={settings.topK}
              onChange={(value) => setSettings((p) => ({ ...p, topK: typeof value === 'number' ? value : p.topK }))}
            />
          </Field>
          <Field>
            <span>上下文预算（token）</span>
            <InputNumber
              min={300}
              max={32000}
              step={100}
              value={settings.budgetTokens}
              onChange={(value) => setSettings((p) => ({ ...p, budgetTokens: typeof value === 'number' ? value : p.budgetTokens }))}
            />
          </Field>
          <Row>
            <span>也把文档块加入使用 OpenRouter 的对话</span>
            <Switch
              checked={settings.allowCloud}
              onChange={(checked) => setSettings((p) => ({ ...p, allowCloud: checked }))}
            />
          </Row>
          <Row>
            <Button size="small" type="primary" loading={busy} disabled={busy} onClick={() => void saveSettings()}>
              保存设置
            </Button>
          </Row>
        </Card>
        <Card>
          <strong>搜索测试</strong>
          <Row>
            <Input
              value={query}
              placeholder="输入要搜索的问题"
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button size="small" type="primary" loading={busy} disabled={busy || !query.trim() || folders.length === 0} onClick={() => void search()}>
              搜索
            </Button>
          </Row>
          {(hits ?? []).map((hit, index) => (
            <div key={`${hit.folderId}-${hit.file}-${hit.page ?? hit.lines?.[0] ?? 0}-${index}`}>
              <Hint>
                [{index + 1}] {hit.folder}/{hit.file}
                {hit.page ? ` · 第 ${hit.page} 页` : hit.lines ? ` · 行 ${hit.lines[0]}-${hit.lines[1]}` : ''} · 分数 {hit.score}
              </Hint>
              <HitText>{hit.text}</HitText>
            </div>
          ))}
        </Card>
      </Column>
    </Wrap>
  );
}
