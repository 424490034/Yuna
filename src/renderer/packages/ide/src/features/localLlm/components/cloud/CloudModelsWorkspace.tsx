/**
 * 云端模型页：读取 IDE 已启用模型，按提供商分组勾选本地模型窗口可用模型。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Checkbox } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type { CloudModelOption, CloudState } from '../../../../../../../../shared/localLlm/cloud';
import { localLlmApi } from '../../apis/localLlmApi';
import {
  HeadActions,
  HeadTitleBox,
  MetaLine,
  NoticeBar,
  PageCanvas,
  PageHeader,
} from '../plinth/plinthPage.styles';
import { ChipPill, Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import {
  CountItem,
  CountLabel,
  CountRow,
  CountValue,
  EmptyCard,
  EmptyText,
  EmptyTitle,
  ErrorActions,
  HeroGrid,
  ModelBody,
  ModelList,
  ModelName,
  ModelRow,
  ProviderCard,
  ProviderHead,
  ProviderIdentity,
  ProviderMeta,
  ProviderName,
  ProviderStack,
  Reason,
  RequestName,
  ScopeCard,
  ScopeList,
  ScopeTitle,
  StateWrap,
  SummaryCard,
  SummaryLabel,
  SummaryNumber,
  SummaryText,
} from './cloudModelsWorkspaceStyled';

// 云端模型页
export function CloudModelsWorkspace(): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 云端页状态
  const [state, setState] = useState<CloudState | null>(null);
  // 读取中
  const [loading, setLoading] = useState(true);
  // 正在保存的模型引用
  const [savingKey, setSavingKey] = useState<string | null>(null);
  // 错误提示
  const [error, setError] = useState<string | null>(null);

  // 首次进入读取 IDE 模型状态
  useEffect(() => {
    let active = true;
    setLoading(true);
    localLlmApi
      .cloudState()
      .then((next) => {
        if (!active) return;
        setState(next);
        setError(null);
      })
      .catch(() => {
        if (active) setError('llm.无法读取 IDE 模型设置，请确认 IDE 已配置模型。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 手动刷新 IDE 模型状态
  const refresh = useCallback(async (): Promise<void> => {
    if (loading || savingKey) return;
    setLoading(true);
    setError(null);
    try {
      setState(await localLlmApi.cloudState());
    } catch {
      setError('llm.无法读取 IDE 模型设置，请确认 IDE 已配置模型。');
    } finally {
      setLoading(false);
    }
  }, [loading, savingKey]);

  // 切换一个模型的勾选状态；保留失效模型的已选值以便重新启用后恢复
  const toggleModel = useCallback(
    async (model: CloudModelOption): Promise<void> => {
      if (!state || savingKey || !model.available) return;
      const selected = state.providers.flatMap((provider) =>
        provider.models.filter((item) => item.selected).map((item) => item.key),
      );
      const next = model.selected
        ? selected.filter((key) => key !== model.key)
        : [...selected, model.key];
      setSavingKey(model.key);
      setError(null);
      try {
        setState(await localLlmApi.cloudSetSelection([...new Set(next)]));
      } catch {
        setError('llm.保存云端模型选择失败，请稍后重试。');
      } finally {
        setSavingKey(null);
      }
    },
    [savingKey, state],
  );

  // 当前是否正在保存
  const selecting = savingKey !== null;
  // IDE 中是否仍有模型提供商
  const hasProviders = (state?.providers.length ?? 0) > 0;

  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.IDE 内部模型 · 统一选择')}</Eyebrow>
          <ViewTitle>{t('llm.云端')}</ViewTitle>
          <MetaLine>
            {t('llm.从 IDE 已配置的提供商与模型中勾选可用模型；勾选只决定本地模型窗口的云端列表，不修改 IDE 设置。')}
          </MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <ChipPill $tone={state && state.availableCount > 0 ? 'success' : 'neutral'}>
            {t('llm.可用 {{p0}}', { p0: state?.availableCount ?? 0 })}
          </ChipPill>
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            disabled={loading || selecting}
            onClick={() => void refresh()}
          >
            {t('llm.刷新')}
          </Button>
        </HeadActions>
      </PageHeader>
      {error ? (
        <NoticeBar role="alert">
          {t(error)}
          <ErrorActions>
            <Button size="small" loading={loading} disabled={loading || selecting} onClick={() => void refresh()}>
              {t('llm.重试')}
            </Button>
          </ErrorActions>
        </NoticeBar>
      ) : null}
      <HeroGrid>
        <SummaryCard>
          <SummaryLabel>{t('llm.本地模型窗口已选')}</SummaryLabel>
          <SummaryNumber>{state?.selectedCount ?? 0}</SummaryNumber>
          <SummaryText>
            {t('llm.已选且当前可用的模型会出现在模型选择器中；失效模型保留勾选，恢复可用后自动重新出现。')}
          </SummaryText>
          <CountRow>
            <CountItem>
              <CountValue>{state?.enabledCount ?? 0}</CountValue>
              <CountLabel>{t('llm.IDE 已启用')}</CountLabel>
            </CountItem>
            <CountItem>
              <CountValue>{state?.availableCount ?? 0}</CountValue>
              <CountLabel>{t('llm.当前可用')}</CountLabel>
            </CountItem>
          </CountRow>
        </SummaryCard>
        <ScopeCard>
          <ScopeTitle>{t('llm.这些模型会在哪里使用')}</ScopeTitle>
          <ScopeList>
            <li>{t('llm.编码对话的模型选择器')}</li>
            <li>{t('llm.写作、写作引导与写作项目模型')}</li>
            <li>{t('llm.冒险模式与逆向练习')}</li>
            <li>{t('llm.开发者页启动的 OpenAI 兼容接口')}</li>
          </ScopeList>
          <SummaryText>{t('llm.调用时使用 IDE 的提供商标识、端点、协议和凭据；不会改投到其他提供商。')}</SummaryText>
        </ScopeCard>
      </HeroGrid>
      {!state && loading ? (
        <EmptyCard>
          <EmptyTitle>{t('llm.正在读取 IDE 模型…')}</EmptyTitle>
          <EmptyText>{t('llm.模型较多时需要稍等片刻。')}</EmptyText>
        </EmptyCard>
      ) : null}
      {state && !hasProviders ? (
        <EmptyCard>
          <EmptyTitle>{t('llm.还没有可选择的 IDE 模型')}</EmptyTitle>
          <EmptyText>{t('llm.请先在 IDE 的模型设置中添加提供商，启用至少一个模型，再回到这里刷新。')}</EmptyText>
        </EmptyCard>
      ) : null}
      {state && hasProviders ? (
        <ProviderStack>
          {state.providers.map((provider) => (
            <ProviderCard key={provider.id}>
              <ProviderHead>
                <ProviderIdentity>
                  <ProviderName>{provider.name}</ProviderName>
                  <ProviderMeta>
                    {provider.id}
                    {provider.paradigm ? ` · ${provider.paradigm}` : ''}
                  </ProviderMeta>
                </ProviderIdentity>
                <ChipPill>{t('llm.{{p0}} 个模型', { p0: provider.models.length })}</ChipPill>
              </ProviderHead>
              <ModelList>
                {provider.models.map((model) => (
                  <ModelRow key={model.key} $disabled={!model.available || selecting}>
                    <Checkbox
                      checked={model.selected}
                      disabled={!model.available || selecting}
                      aria-label={t('llm.选择云端模型 {{p0}}', { p0: model.displayName })}
                      onChange={() => void toggleModel(model)}
                    />
                    <ModelBody>
                      <ModelName>{model.displayName}</ModelName>
                      <RequestName>{model.requestName || model.entryId}</RequestName>
                      {model.reason ? <Reason>{model.reason}</Reason> : null}
                    </ModelBody>
                    <StateWrap>
                      <ChipPill $tone={!model.available ? 'warning' : model.selected ? 'accent' : 'neutral'}>
                        {!model.available
                          ? t('llm.不可用')
                          : model.selected
                            ? t('llm.已启用')
                            : t('llm.未启用')}
                      </ChipPill>
                    </StateWrap>
                  </ModelRow>
                ))}
              </ModelList>
            </ProviderCard>
          ))}
        </ProviderStack>
      ) : null}
    </PageCanvas>
  );
}
