/**
 * OpenRouter 页面：密钥与额度、每日限额、模型目录（添加）与已添加模型。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Switch } from 'antd';
import styled from 'styled-components';
import type {
  CloudCatalog,
  CloudState,
} from '../../../../../../../../shared/localLlm/cloud';
import { formatPerMillion, formatUsd } from '../../../../../../../../shared/localLlm/cloud';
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

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 模型行
const ModelRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px solid ${theme.borderSoft};
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
`;

// 模型名
const ModelName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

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

  // 添加模型
  const addModel = useCallback(async (slug: string) => {
    try {
      setState(await localLlmApi.cloudAddModel(slug));
      setMessage(`已添加 ${slug}`);
    } catch {
      setMessage('添加失败');
    }
  }, []);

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

  // 修改选项
  const setOptions = useCallback(
    async (patch: { dailyLimitUsd?: number | null; allowTraining?: boolean }) => {
      try {
        setState(await localLlmApi.cloudSetOptions(patch));
      } catch {
        setMessage('保存选项失败');
      }
    },
    [],
  );

  // 切换 allowApps
  const toggleApps = useCallback(
    async (slug: string, allowApps: boolean) => {
      try {
        setState(await localLlmApi.cloudUpdateModel(slug, { allowApps }));
      } catch {
        setMessage('保存失败');
      }
    },
    [],
  );

  const addedSlugs = new Set((state?.models ?? []).map((model) => model.slug));

  return (
    <Wrap>
      <Column>
        <Title>OpenRouter</Title>
        <Hint>
          使用在 OpenRouter 运行的模型（按量付费，标记 Free 的免费）。每日限额限制花费；本机模型不受影响。
        </Hint>
        {message ? <Hint>{message}</Hint> : null}
        <Card>
          <Row>
            <strong>密钥</strong>
            <Hint>{state?.keySaved ? '已保存' : '未保存'}</Hint>
            <Button
              size="small"
              title="重新校验密钥与额度"
              aria-label="重新检查密钥"
              loading={busy}
              disabled={busy}
              onClick={() => void checkKey()}
            >
              重新检查
            </Button>
          </Row>
          <Hint>
            {state?.key
              ? `${state.key.label || 'OpenRouter'} · 今日已用 ${formatUsd(Math.round(state.key.usageToday * 1_000_000))}${
                  state.key.limitRemaining !== null ? ` · 额度剩余 $${state.key.limitRemaining}` : ''
                }${state.key.freeTier ? ' · 免费层' : ''}`
              : '尚未检查密钥信息'}
          </Hint>
          {state?.error ? <Hint>{state.error}</Hint> : null}
          <Row>
            <Input.Password
              value={keyInput}
              placeholder="sk-or-..."
              onChange={(event) => setKeyInput(event.target.value)}
            />
            <Button type="primary" size="small" loading={busy} disabled={busy || !keyInput.trim()} onClick={() => void saveKey()}>
              保存密钥
            </Button>
          </Row>
        </Card>
        <Card>
          <Row>
            <strong>每日限额（美元）</strong>
            <InputNumber
              min={0}
              step={0.5}
              value={state?.options.dailyLimitUsd ?? undefined}
              onChange={(value) =>
                void setOptions({ dailyLimitUsd: typeof value === 'number' ? value : null })
              }
            />
            <Hint>今日已花 {formatUsd(state?.spend.spent ?? 0)}</Hint>
          </Row>
          <Row>
            <span>允许路由到会保留 / 训练提示的提供方</span>
            <Switch
              checked={state?.options.allowTraining ?? false}
              onChange={(checked) => void setOptions({ allowTraining: checked })}
            />
          </Row>
        </Card>
        <Card>
          <strong>已添加的模型（{state?.models.length ?? 0}）</strong>
          {(state?.models ?? []).map((model) => (
            <ModelRow key={model.slug}>
              <ModelName>{model.info.name || model.slug}</ModelName>
              <Hint>
                {formatPerMillion(model.info.prices.prompt)} / {formatPerMillion(model.info.prices.completion)} 每百万
              </Hint>
              {model.info.supportedParameters?.length ? (
                <Hint>支持：{model.info.supportedParameters.slice(0, 4).join('、')}</Hint>
              ) : null}
              <Switch
                size="small"
                checked={model.allowApps}
                onChange={(checked) => void toggleApps(model.slug, checked)}
              />
              <Hint>其他程序</Hint>
              <Button size="small" danger loading={busy} disabled={busy} onClick={() => void removeModel(model.slug)}>
                移除
              </Button>
            </ModelRow>
          ))}
        </Card>
        <Card>
          <strong>模型目录（{catalog?.models.length ?? 0}）</strong>
          <Input
            value={query}
            placeholder="搜索模型"
            onChange={(event) => setQuery(event.target.value)}
          />
          {filtered.map((model) => (
            <ModelRow key={model.slug}>
              <ModelName>{model.name || model.slug}</ModelName>
              <Hint>
                {model.free ? 'Free' : `${formatPerMillion(model.prices.prompt)} / ${formatPerMillion(model.prices.completion)}`}
              </Hint>
              <Button size="small" disabled={addedSlugs.has(model.slug)} onClick={() => void addModel(model.slug)}>
                {addedSlugs.has(model.slug) ? '已添加' : '添加'}
              </Button>
            </ModelRow>
          ))}
        </Card>
      </Column>
    </Wrap>
  );
}
