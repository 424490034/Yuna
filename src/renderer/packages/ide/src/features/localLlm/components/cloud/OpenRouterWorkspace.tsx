import { PageCanvas, PageHeader, HeadTitleBox, MetaLine, HeadActions, CardGrid, SideStack, NoticeBar } from '../plinth/plinthPage.styles';
import { ChipPill } from '../../theme/plinthShell.styles';
/**
 * OpenRouter 页面：密钥与额度、每日限额、模型目录（添加）与已添加模型。
 */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Switch } from 'antd';
import type {
  CloudCatalog,
  CloudState,
} from '../../../../../../../../shared/localLlm/cloud';
import { formatPerMillion, formatUsd } from '../../../../../../../../shared/localLlm/cloud';
import { localLlmApi } from '../../apis/localLlmApi';
import { Card, Row, Hint, ModelRow, ModelName } from './openRouterWorkspaceStyled';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';

// OpenRouter 页面
export function OpenRouterWorkspace(): ReactElement {
  // 状态
  const [state, setState] = useState<CloudState | null>(null);
  // 目录
  const [catalog, setCatalog] = useState<CloudCatalog | null>(null);
  // 密钥输入
  const [keyInput, setKeyInput] = useState('');
  // 目录搜索
  const [query, setQuery] = useState('');
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);

  // 读取状态
  const refresh = useCallback(async () => {
    try {
      setState(await localLlmApi.cloudState());
    } catch {
      setMessage('无法读取 OpenRouter 状态');
    }
  }, []);

  // 打开时读取
  useEffect(() => {
    void refresh();
    void localLlmApi
      .cloudCatalog(false)
      .then(setCatalog)
      .catch(() => undefined);
  }, [refresh]);

  // 目录筛选
  const filtered = useMemo(() => {
    const list = catalog?.models ?? [];
    const q = query.trim().toLowerCase();
    return (q ? list.filter((model) => model.slug.toLowerCase().includes(q) || model.name.toLowerCase().includes(q)) : list).slice(0, 60);
  }, [catalog, query]);

  // 保存密钥
  const saveKey = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setState(await localLlmApi.cloudSetKey(keyInput));
      setKeyInput('');
      setMessage('密钥已保存');
    } catch {
      setMessage('密钥无效或无法连接 OpenRouter');
    } finally {
      setBusy(false);
    }
  }, [busy, keyInput]);

  // 检查密钥
  const checkKey = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setState(await localLlmApi.cloudCheckKey());
    } catch {
      setMessage('检查密钥失败');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  // 选项与模型写入请求序号（只让最新一次响应落 state，防乱序覆盖）与并发锁
  const writeSeqRef = useRef(0);
  const optionLockRef = useRef(false);
  // 添加模型
  const addModel = useCallback(async (slug: string) => {
    if (busy) return;
    const seq = ++writeSeqRef.current;
    setBusy(true);
    try {
      const next = await localLlmApi.cloudAddModel(slug);
      if (seq === writeSeqRef.current) setState(next);
      setMessage(`已添加 ${slug}`);
    } catch {
      setMessage('添加失败');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  // 移除模型
  const removeModel = useCallback(async (slug: string) => {
    if (busy) return;
    setBusy(true);
    try {
      setState(await localLlmApi.cloudRemoveModel(slug));
    } catch {
      setMessage('移除失败');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  // 限额修改防抖定时器（合并连续输入的多次变化，只把最新值发给后端）
  const optionsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 修改选项（防抖合并连续变更，避免丢最后一次输入与并发乱序）
  const setOptions = useCallback(
    async (patch: { dailyLimitUsd?: number | null; allowTraining?: boolean }) => {
      if (optionsTimerRef.current) clearTimeout(optionsTimerRef.current);
      optionsTimerRef.current = setTimeout(() => {
        optionsTimerRef.current = null;
        const seq = ++writeSeqRef.current;
        localLlmApi.cloudSetOptions(patch)
          .then((next) => {
            if (seq === writeSeqRef.current) setState(next);
          })
          .catch(() => setMessage('保存选项失败'));
      }, 250);
    },
    [],
  );

  // 切换 allowApps
  const toggleApps = useCallback(
    async (slug: string, allowApps: boolean) => {
      if (optionLockRef.current) return;
      optionLockRef.current = true;
      const seq = ++writeSeqRef.current;
      try {
        const next = await localLlmApi.cloudUpdateModel(slug, { allowApps });
        if (seq === writeSeqRef.current) setState(next);
      } catch {
        setMessage('保存失败');
      } finally {
        optionLockRef.current = false;
      }
    },
    [],
  );

  const addedSlugs = new Set((state?.models ?? []).map((model) => model.slug));

  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>云端模型 · 按量付费</Eyebrow>
          <ViewTitle>OpenRouter</ViewTitle>
          <MetaLine>接入在 OpenRouter 运行的模型（标记 Free 的免费）。每日限额只约束云端花费，本机模型不受影响。</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <ChipPill $tone={state?.keySaved ? 'success' : 'neutral'}>{state?.keySaved ? '密钥已保存' : '未保存密钥'}</ChipPill>
        </HeadActions>
      </PageHeader>
      {message ? <NoticeBar>{message}</NoticeBar> : null}
      <CardGrid $template="minmax(0, 1.05fr) minmax(0, 1.3fr)">
        <SideStack>
          <Card>
            <Row>
              <strong>密钥</strong>
              <Hint>{state?.keySaved ? '已保存' : '未保存'}</Hint>
              <Button size="small" title="重新校验密钥与额度" aria-label="重新检查密钥" loading={busy} disabled={busy} onClick={() => void checkKey()}>重新检查</Button>
            </Row>
            <Hint>
              {state?.key
                ? `${state.key.label || 'OpenRouter'} · 今日已用 ${formatUsd(Math.round(state.key.usageToday * 1_000_000))}${state.key.limitRemaining !== null ? ` · 额度剩余 $${state.key.limitRemaining}` : ''}${state.key.freeTier ? ' · 免费层' : ''}`
                : '尚未检查密钥信息'}
            </Hint>
            {state?.error ? <Hint>{state.error}</Hint> : null}
            <Row>
              <Input.Password value={keyInput} placeholder="sk-or-..." onChange={(event) => setKeyInput(event.target.value)} />
              <Button type="primary" size="small" loading={busy} disabled={busy || !keyInput.trim()} onClick={() => void saveKey()}>保存密钥</Button>
            </Row>
          </Card>
          <Card>
            <strong>用量与隐私控制</strong>
            <Row>
              <span>每日限额（美元）</span>
              <InputNumber min={0} step={0.5} value={state?.options.dailyLimitUsd ?? undefined} onChange={(value) => void setOptions({ dailyLimitUsd: typeof value === 'number' ? value : null })} />
              <Hint>今日已花 {formatUsd(state?.spend.spent ?? 0)}</Hint>
            </Row>
            <Row>
              <span>允许路由到会保留 / 训练提示的提供方</span>
              <Switch checked={state?.options.allowTraining ?? false} onChange={(checked) => void setOptions({ allowTraining: checked })} />
            </Row>
          </Card>
          <Card>
            <strong>已添加的模型（{state?.models.length ?? 0}）</strong>
            {(state?.models ?? []).map((model) => (
              <ModelRow key={model.slug}>
                <ModelName>{model.info.name || model.slug}</ModelName>
                <Hint>{formatPerMillion(model.info.prices.prompt)} / {formatPerMillion(model.info.prices.completion)} 每百万</Hint>
                <Switch size="small" checked={model.allowApps} onChange={(checked) => void toggleApps(model.slug, checked)} />
                <Hint>其他程序</Hint>
                <Button size="small" danger loading={busy} disabled={busy} onClick={() => void removeModel(model.slug)}>移除</Button>
              </ModelRow>
            ))}
          </Card>
        </SideStack>
        <SideStack>
          <Card>
            <strong>模型目录（{catalog?.models.length ?? 0}）</strong>
            <Input value={query} placeholder="搜索模型" onChange={(event) => setQuery(event.target.value)} />
            {filtered.map((model) => (
              <ModelRow key={model.slug}>
                <ModelName>{model.name || model.slug}</ModelName>
                <Hint>{model.free ? 'Free' : `${formatPerMillion(model.prices.prompt)} / ${formatPerMillion(model.prices.completion)}`}</Hint>
                <Button size="small" loading={busy} disabled={busy || addedSlugs.has(model.slug)} onClick={() => void addModel(model.slug)}>{addedSlugs.has(model.slug) ? '已添加' : '添加'}</Button>
              </ModelRow>
            ))}
          </Card>
        </SideStack>
      </CardGrid>
    </PageCanvas>
  );
}
