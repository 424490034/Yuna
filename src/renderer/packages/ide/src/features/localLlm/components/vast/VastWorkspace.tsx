import { PageCanvas, PageHeader, HeadTitleBox, MetaLine, HeadActions, CardGrid, SideStack, NoticeBar } from '../plinth/plinthPage.styles';
import { ChipPill } from '../../theme/plinthShell.styles';
/**
 * vast.ai 面板：密钥与余额、实例列表与开关 / 销毁、优惠搜索、忽略 / 收藏机器。
 */
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input } from 'antd';
import { useVastAccount } from '../../hooks/useVastAccount';
import { useVastRemoteOps } from '../../hooks/useVastRemoteOps';
import { Card, Row, Hint } from './vastWorkspaceStyled';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { VastInstancesCard } from './VastInstancesCard';
import { VastOffersCard } from './VastOffersCard';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// vast.ai 面板
export function VastWorkspace(): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 账户数据（状态 / 实例 / 租用 / 优惠 / 名单）
  const {
    status,
    keyInput,
    setKeyInput,
    instances,
    offers,
    hiddenCount,
    filter,
    setFilter,
    machines,
    busy,
    rentals,
    renting,
    marking,
    attaching,
    pageLoading,
    refresh,
    saveKey,
    loadInstances,
    act,
    rentOffer,
    toggleAttach,
    search,
    mark,
  } = useVastAccount({ setMessage });
  // 实例远程操作（探测 / 任务 / 隧道 / 模型文件）
  const {
    opInstanceId,
    setOpInstanceId,
    modelPath,
    setModelPath,
    mmprojPath,
    setMmprojPath,
    opPort,
    setOpPort,
    ops,
    starting: opsStarting,
    tunnels,
    tunnelBusy,
    repo,
    setRepo,
    localPath,
    setLocalPath,
    modelFiles,
    filesBusy,
    probing,
    probes,
    loadModelFiles,
    downloadModel,
    loadTunnels,
    openTunnel,
    closeTunnel,
    runOp,
    uploadLocal,
    probeInstance,
    forgetHostkey,
  } = useVastRemoteOps({ setMessage });

  // 首次挂载读取隧道
  useEffect(() => {
    void loadTunnels();
  }, [loadTunnels]);

  const ignored = new Set((machines?.ignored ?? []).map((m) => m.machineId));
  const favorites = new Set((machines?.favorites ?? []).map((m) => m.machineId));

  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.云端算力 · vast.ai 实例管理')}</Eyebrow>
          <ViewTitle>{t('llm.GPU 租用')}</ViewTitle>
          <MetaLine>{t('llm.左边管理已租用实例与模型同步，右边筛选可租机器；实例需自行配置运行环境。')}</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <ChipPill $tone={status?.keySaved ? 'success' : 'neutral'}>
            {status?.keySaved ? t('llm.已配置密钥') : t('llm.未配置密钥')}
          </ChipPill>
          <Button loading={pageLoading} disabled={pageLoading} onClick={() => void refresh()}>
            {t('llm.刷新')}
          </Button>
        </HeadActions>
      </PageHeader>
      {message ? <NoticeBar>{message}</NoticeBar> : null}
      <Card>
        <Row>
          <strong>{t('llm.API 密钥')}</strong>
          <Hint>
            {status?.keySaved
              ? status.credit !== null
                ? t('llm.已配置（{{p0}}） · 余额 ${{p1}}', {
                    p0: status.keySource ?? '',
                    p1: status.credit,
                  })
                : t('llm.已配置（{{p0}}）', { p0: status.keySource ?? '' })
              : t('llm.未配置')}
          </Hint>
        </Row>
        {status?.error ? <NoticeBar>{status.error}</NoticeBar> : null}
        <Row>
          <Input.Password
            value={keyInput}
            placeholder={t('llm.vast.ai API key（留空保存 = 清除应用内密钥）')}
            onChange={(event) => setKeyInput(event.target.value)}
          />
          <Button type="primary" loading={busy} disabled={busy} onClick={() => void saveKey()}>
            {t('llm.保存密钥')}
          </Button>
        </Row>
      </Card>
      <CardGrid>
        <SideStack>
          <VastInstancesCard
            instances={instances}
            mmprojPath={mmprojPath}
            onSetMmprojPath={(value) => setMmprojPath(value)}
            opsStarting={opsStarting}
            busy={busy}
            pageLoading={pageLoading}
            opInstanceId={opInstanceId}
            modelPath={modelPath}
            opPort={opPort}
            repo={repo}
            localPath={localPath}
            modelFiles={modelFiles}
            ops={ops}
            tunnels={tunnels}
            rentals={rentals}
            attaching={attaching}
            tunnelBusy={tunnelBusy}
            filesBusy={filesBusy}
            probing={probing}
            probes={probes}
            onSetOpInstance={(value) => setOpInstanceId(value)}
            onSetModelPath={(value) => setModelPath(value)}
            onSetOpPort={(value) => setOpPort(value)}
            onSetRepo={(value) => setRepo(value)}
            onSetLocalPath={(value) => setLocalPath(value)}
            onRunOp={(kind) => void runOp(kind)}
            onDownload={() => void downloadModel()}
            onUpload={() => void uploadLocal()}
            onListFiles={() => void loadModelFiles()}
            onOpenTunnel={() => void openTunnel()}
            onCloseTunnel={(key) => void closeTunnel(key)}
            onProbe={(id) => void probeInstance(id)}
            onToggleAttach={(id, attach) => void toggleAttach(id, attach)}
            onForgetHostkey={(id) => void forgetHostkey(id)}
            onAct={(id, action) => void act(id, action)}
            onLoadInstances={() => void loadInstances()}
            onRefresh={() => void refresh()}
          />
        </SideStack>
        <SideStack>
          <VastOffersCard
            filter={filter}
            onFilter={(patch) => setFilter((previous) => ({ ...previous, ...patch }))}
            busy={busy}
            onSearch={() => void search()}
            offers={offers}
            hiddenCount={hiddenCount}
            renting={renting}
            marking={marking}
            ignored={ignored}
            favorites={favorites}
            machines={machines}
            onRent={(id) => void rentOffer(id)}
            onMark={(kind, machineId, unmark) => void mark(kind, machineId, unmark)}
          />
        </SideStack>
      </CardGrid>
    </PageCanvas>
  );
}
