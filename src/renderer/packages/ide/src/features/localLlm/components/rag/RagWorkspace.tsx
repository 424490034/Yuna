/**
 * 文档文件夹（RAG）页：添加文件夹、索引状态、设置与搜索测试。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select, Switch } from 'antd';
import type {
  RagFolder,
  RagHit,
  RagSettings,
} from '../../../../../../../../shared/localLlm/rag';
import { DEFAULT_RAG_SETTINGS } from '../../../../../../../../shared/localLlm/rag';
import { localLlmApi } from '../../apis/localLlmApi';
import {
  Field,
  FolderRow,
  Hint,
  HitText,
  Row,
  SearchResults,
  ToggleRow,
} from './ragWorkspaceStyled';
import {
  CardGrid,
  HeadActions,
  HeadTitleBox,
  MetaLine,
  NoticeBar,
  PageCanvas,
  PageHeader,
  PlinthCard,
} from '../plinth/plinthPage.styles';
import { ChipPill } from '../../theme/plinthShell.styles';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 文档页
export function RagWorkspace(): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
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
      setMessage(t('llm.无法读取文档文件夹'));
    }
  }, [t]);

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
      setMessage(result.ok ? t('llm.已添加文件夹，开始索引') : result.error);
      if (result.ok) setFolderPath('');
      await refresh();
    } catch {
      setMessage(t('llm.添加文件夹失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, folderPath, refresh, t]);

  // 重建索引
  const reindex = useCallback(
    async (id: string, full: boolean) => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.ragReindex(id, full);
        await refresh();
      } catch {
        setMessage(t('llm.重建索引失败'));
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, t],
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
        setMessage(t('llm.移除失败'));
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, t],
  );

  // 保存设置
  const saveSettings = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setSettings(await localLlmApi.ragSettingsSave(settings));
      setMessage(t('llm.RAG 设置已保存'));
    } catch {
      setMessage(t('llm.保存失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, settings, t]);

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
        setMessage(t('llm.命中 {{p0}} 段', { p0: result.hits.length }));
      } else {
        setMessage(result.error);
      }
    } catch {
      setMessage(t('llm.搜索失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, folders, query, t]);

  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.本地检索 · 嵌入索引')}</Eyebrow>
          <ViewTitle>{t('llm.文档')}</ViewTitle>
      <MetaLine>{t('llm.把笔记、PDF、Word/Excel/PPT、代码所在文件夹加入嵌入索引；先在右侧选择嵌入模型，再在对话中引用文档块。')}</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <ChipPill $tone={folders.length > 0 ? 'success' : 'neutral'}>{t('llm.已索引 {{p0}} 个文件夹', { p0: folders.length })}</ChipPill>
        </HeadActions>
      </PageHeader>
      {message ? <NoticeBar>{message}</NoticeBar> : null}
      <CardGrid $template="minmax(0, 1.35fr) minmax(360px, 1fr)">
        <PlinthCard>
          <strong>{t('llm.文档文件夹（{{p0}}）', { p0: folders.length })}</strong>
          <Row>
            <Input
              value={folderPath}
              placeholder={t('llm.文件夹绝对路径，例如 D:\\notes')}
              onChange={(event) => setFolderPath(event.target.value)}
            />
            <Button size="small" type="primary" loading={busy} disabled={busy || !folderPath.trim()} onClick={() => void addFolder()}>
              {t('llm.添加')}
            </Button>
          </Row>
          {folders.length === 0 ? <Hint>{t('llm.还没有文件夹。')}</Hint> : null}
          {folders.map((folder) => (
            <FolderRow key={folder.id}>
              <span>
                <strong>{folder.name}</strong> · {t('llm.{{p0}} 个文件 · {{p1}} 块 · {{p2}} 跳过', { p0: folder.files, p1: folder.chunks, p2: folder.skipped })}
              </span>
              <Hint>
                {folder.state === 'indexing'
                  ? t('llm.索引中 {{p0}}/{{p1}}', { p0: folder.progress?.done ?? 0, p1: folder.progress?.total ?? 0 })
                  : folder.error
                    ? t('llm.错误：{{p0}}', { p0: folder.error })
                    : `${folder.model ?? t('llm.未建索引')}${folder.indexedAt ? ` · ${new Date(folder.indexedAt).toLocaleTimeString()}` : ''}`}
              </Hint>
              <Button size="small" loading={busy} disabled={busy} onClick={() => void reindex(folder.id, false)}>
                {t('llm.更新索引')}
              </Button>
              <Button size="small" loading={busy} disabled={busy} onClick={() => void reindex(folder.id, true)}>
                {t('llm.完全重建')}
              </Button>
              <Button size="small" danger loading={busy} disabled={busy} onClick={() => void remove(folder.id)}>
                {t('llm.移除')}
              </Button>
            </FolderRow>
          ))}
        </PlinthCard>
        <PlinthCard>
          <strong>{t('llm.嵌入与检索设置')}</strong>
          <Field>
            <span>{t('llm.嵌入模型')}</span>
            <Select
              value={settings.embeddingModelId ?? undefined}
              placeholder={t('llm.选择一个嵌入模型')}
              options={models.map((model) => ({ value: model.id, label: model.name }))}
              onChange={(value: string) => setSettings((p) => ({ ...p, embeddingModelId: value }))}
            />
          </Field>
          <Field>
            <span>{t('llm.嵌入模型 GPU 层数（0 = 仅 CPU）')}</span>
            <InputNumber
              min={0}
              max={999}
              value={settings.gpuLayers}
              onChange={(value) => setSettings((p) => ({ ...p, gpuLayers: typeof value === 'number' ? value : p.gpuLayers }))}
            />
          </Field>
          <Field>
            <span>{t('llm.每次检索的块数（topK）')}</span>
            <InputNumber
              min={1}
              max={30}
              value={settings.topK}
              onChange={(value) => setSettings((p) => ({ ...p, topK: typeof value === 'number' ? value : p.topK }))}
            />
          </Field>
          <Field>
            <span>{t('llm.上下文预算（token）')}</span>
            <InputNumber
              min={300}
              max={32000}
              step={100}
              value={settings.budgetTokens}
              onChange={(value) => setSettings((p) => ({ ...p, budgetTokens: typeof value === 'number' ? value : p.budgetTokens }))}
            />
          </Field>
          <ToggleRow>
            <Switch
              checked={settings.allowCloud}
              onChange={(checked) => setSettings((p) => ({ ...p, allowCloud: checked }))}
            />
            <span>{t('llm.也把文档块加入使用云端模型的对话')}</span>
          </ToggleRow>
          <Row>
            <Button size="small" type="primary" loading={busy} disabled={busy} onClick={() => void saveSettings()}>
              {t('llm.保存设置')}
            </Button>
          </Row>
        </PlinthCard>
      </CardGrid>
      <PlinthCard>
          <strong>{t('llm.检索测试（看看能搜到哪几段）')}</strong>
          <Row>
            <Input
              value={query}
              placeholder={t('llm.输入要搜索的问题')}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button size="small" type="primary" loading={busy} disabled={busy || !query.trim() || folders.length === 0} onClick={() => void search()}>
              {t('llm.搜索')}
            </Button>
          </Row>
          <SearchResults>
            {(hits ?? []).map((hit, index) => (
              <div key={`${hit.folderId}-${hit.file}-${hit.page ?? hit.lines?.[0] ?? 0}-${index}`}>
                <Hint>
                  [{index + 1}] {hit.folder}/{hit.file}
                  {hit.page
                    ? ` · ${t('llm.第 {{p0}} 页', { p0: hit.page })}`
                    : hit.lines
                      ? ` · ${t('llm.行 {{p0}}-{{p1}}', { p0: hit.lines[0], p1: hit.lines[1] })}`
                      : ''}
                  {' · '}
                  {t('llm.分数 {{p0}}', { p0: hit.score })}
                </Hint>
                <HitText>{hit.text}</HitText>
              </div>
            ))}
          </SearchResults>
        </PlinthCard>
    </PageCanvas>
  );
}
