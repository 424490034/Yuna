/**
 * Adventure 游玩视图：段落路径、选项、自由行动输入、重试与状态面板。
 */
import { useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Popconfirm } from 'antd';
import {
  ArrowLeftOutlined,
  CopyOutlined,
  DeleteOutlined,
  ReloadOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  pathTo,
} from '../../../../../../../../shared/localLlm/adventure';
import { ModeReloadBar } from '../ModeReloadBar';
import type { AdventureWorkspaceController } from '../../hooks/useAdventureWorkspace';
import { localLlmApi } from '../../apis/localLlmApi';
import { jobStatusText, stepText } from './adventurePlayHelpers';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { Wrap, Header, Title, Status, Body, Column, Passage, Step, ChoiceList, ActionRow, Notice, ErrorNotice, StatePanel, EndTag } from './adventurePlayViewStyled';

// 游玩视图属性
interface AdventurePlayViewProps {
  // 窗口状态
  state: AdventureWorkspaceController;
}


// 游玩视图
export function AdventurePlayView(props: AdventurePlayViewProps): ReactElement {
  const { state } = props;
  // 界面翻译函数
  const t = useLocalLlmT();
  const adv = state.adv;
  const [typed, setTyped] = useState('');
  // 修改设定弹窗与表单
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupDraft, setSetupDraft] = useState({ title: '', genre: '', premise: '', character: '', tone: '', choiceCount: 3 });
  // 手改当前段落弹窗与表单
  const [editOpen, setEditOpen] = useState(false);
  const [editText, setEditText] = useState('');
  const [editChoices, setEditChoices] = useState('');
  // 编辑保存中状态
  const [editBusy, setEditBusy] = useState(false);
  // 打开修改设定弹窗
  const openSetupModal = useCallback(() => {
    if (!adv) return;
    setSetupDraft({
      title: adv.setup.title,
      genre: adv.setup.genre ?? '',
      premise: adv.setup.premise ?? '',
      character: adv.setup.character ?? '',
      tone: adv.setup.tone ?? '',
      choiceCount: adv.setup.choiceCount ?? 3,
    });
    setSetupOpen(true);
  }, [adv]);
  // 提交保存设定修改
  const saveSetup = useCallback(async () => {
    if (!adv || editBusy || !setupDraft.title.trim()) return;
    setEditBusy(true);
    try {
      await localLlmApi.adventureUpdateSetup(adv.id, {
        title: setupDraft.title.trim(),
        genre: setupDraft.genre.trim(),
        premise: setupDraft.premise.trim(),
        character: setupDraft.character.trim(),
        tone: setupDraft.tone.trim(),
        choiceCount: Math.max(1, Math.min(6, Math.trunc(setupDraft.choiceCount) || 3)),
      });
      await state.open(adv.id);
      setSetupOpen(false);
    } catch {
      setMessage(t('llm.保存设定修改失败'));
    } finally {
      setEditBusy(false);
    }
  }, [adv, editBusy, setupDraft, state, t]);
  const [message, setMessage] = useState<string | null>(null);
  // 导出中
  const [exporting, setExporting] = useState(false);

  // 当前路径
  const path = useMemo(
    () => (adv ? pathTo(adv, state.position) : []),
    [adv, state.position],
  );
  // 当前节点
  const node = state.position && adv ? adv.nodes[state.position] : undefined;
  // 任务是否运行中
  const running =
    state.busy ||
    (state.job !== null &&
    ['queued', 'preparing', 'waiting', 'writing', 'choosing'].includes(state.job.status));

  // 提交自由行动
  // 打开手改当前段落弹窗
  const openEditModal = useCallback(() => {
    if (!node) return;
    setEditText(node.text);
    setEditChoices(node.choices.map((c) => c.text).join('\n'));
    setEditOpen(true);
  }, [node]);
  // 提交手改段落
  const saveEdit = useCallback(async () => {
    if (!adv || !node || editBusy || !editText.trim()) return;
    setEditBusy(true);
    try {
      await localLlmApi.adventureEdit({
        adventureId: adv.id,
        nodeId: node.id,
        rev: node.rev,
        text: editText.trim(),
        choices: editChoices.split('\n').map((s) => s.trim()).filter(Boolean).map((txt, i) => ({ id: node.choices[i]?.id, text: txt })),
      });
      await state.open(adv.id);
      setEditOpen(false);
    } catch {
      setMessage(t('llm.保存段落修改失败（内容可能在别处已变动）'));
    } finally {
      setEditBusy(false);
    }
  }, [adv, editBusy, editChoices, editText, node, state, t]);

  const submitAction = useCallback(() => {
    const text = typed.trim();
    if (!text || running || !node) return;
    setTyped('');
    void state.play({ kind: 'action', text });
  }, [node, running, state, typed]);

  // 复制 Markdown 导出
  const exportStory = useCallback(async () => {
    if (!adv) return;
    if (exporting) return;
    setExporting(true);
    try {
      const result = await localLlmApi.adventureExport(adv.id, state.position);
      await navigator.clipboard.writeText(result.markdown);
      setMessage(t('llm.已把《{{p0}}》的 Markdown 复制到剪贴板（{{p1}}）', { p0: adv.setup.title, p1: result.fileName }));
    } catch {
      setMessage(t('llm.导出失败'));
    } finally {
      setExporting(false);
    }
  }, [adv, exporting, state.position, t]);

  if (!adv) {
    return <Wrap />;
  }

  return (
    <Wrap>
      <Header>
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<ArrowLeftOutlined />}
          title={t('llm.返回冒险列表')}
          aria-label={t('llm.返回冒险列表')}
          onClick={state.close}
        />
        <Title>{adv.setup.title}</Title>
        {state.job ? <Status>{jobStatusText(state.job, t)}</Status> : null}
        <Button size="small" disabled={running || editBusy} onClick={openSetupModal}>
          {t('llm.修改设定')}
        </Button>
        {state.job && !running ? (
          <Button
            size="small"
            onClick={() => {
              if (!state.job) return;
              void localLlmApi.adventureDismiss(state.job.id)
                .then(() => state.open(adv.id))
                .catch(() => setMessage(t('llm.清除任务提示失败')));
            }}
          >
            {t('llm.清除状态')}
          </Button>
        ) : null}
        {running ? (
          <Button
            size="small"
            icon={<StopOutlined />}
            onClick={() => {
              void state.abort();
            }}
          >
            {t('llm.停止')}
          </Button>
        ) : null}
        <Button
          size="small"
          icon={<CopyOutlined />}
          title={t('llm.导出并复制全篇')}
          aria-label={t('llm.复制导出')}
          loading={exporting}
          disabled={exporting}
          onClick={() => void exportStory()}
        >
          {t('llm.复制导出')}
        </Button>
      </Header>
      <ModeReloadBar mode="adventure" modelId={adv.setup.modelId} />
      <Body>
        <Column>
          {path.map((item, index) => (
            <div key={item.id}>
              {index > 0 ? <Step>{stepText(item, t)}</Step> : null}
              <Passage>{item.text}</Passage>
            </div>
          ))}
          {state.job?.warnings.map((warning) => (
            <Notice key={warning}>{warning}</Notice>
          ))}
          {state.job?.status === 'error' ? (
            <ErrorNotice>{state.job.error ?? t('llm.生成失败')}</ErrorNotice>
          ) : null}
          {state.error ? <ErrorNotice>{state.error}</ErrorNotice> : null}
          {message ? <Notice>{message}</Notice> : null}
          {node && !running ? (
            node.ended ? (
              <Notice>{t('llm.故事在这里结束了。你可以输入行动继续，或回到前面的段落。')}</Notice>
            ) : (
              <ChoiceList>
                {node.choices.map((choice) => (
                  <Button
                    key={choice.id}
                    onClick={() => {
                      void state.choose(choice.id, choice.text);
                    }}
                  >
                    {choice.text}
                  </Button>
                ))}
              </ChoiceList>
            )
          ) : null}
          {node ? (
            <>
              <ActionRow>
                <Input
                  value={typed}
                  placeholder={t('llm.或者输入你要做什么…')}
                  disabled={running}
                  onChange={(event) => setTyped(event.target.value)}
                  onPressEnter={submitAction}
                />
                <Button
                  type="primary"
                  loading={running}
                  disabled={running || !typed.trim()}
                  onClick={submitAction}
                >
                  {t('llm.行动')}
                </Button>
              </ActionRow>
              <ActionRow>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  disabled={running}
                  onClick={() => {
                    void state.retry(node.id, 'passage');
                  }}
                >
                  {t('llm.重写这一段')}
                </Button>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  disabled={running}
                  onClick={() => {
                    void state.retry(node.id, 'choices');
                  }}
                >
                  {t('llm.重新生成选项')}
                </Button>
                <Button size="small" disabled={running || editBusy} onClick={openEditModal}>
                  {t('llm.手改段落')}
                </Button>
                {node.parentId !== null ? (
                  <Popconfirm
                    title={t('llm.删除这个分支？')}
                    description={t('llm.这个段落及其后的所有段落都会被删除。')}
                    okText={t('llm.删除')}
                    cancelText={t('llm.取消')}
                    onConfirm={() => {
                      if (!adv) return;
                      void localLlmApi
                        .adventureDeleteBranch(adv.id, node.id, node.rev)
                        .then(() => state.open(adv.id))
                        .catch(() => setMessage(t('llm.删除分支失败')));
                    }}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />} disabled={running}>
                      {t('llm.删除分支')}
                    </Button>
                  </Popconfirm>
                ) : null}
                {node.parentId !== null && adv.nodes[node.parentId] ? (
                  <Button
                    size="small"
                    onClick={() => state.go(node.parentId as string)}
                  >
                    {t('llm.返回上一段')}
                  </Button>
                ) : null}
              </ActionRow>
              <StatePanel>
                <div>
                  {t('llm.物品：{{p0}}', {
                    p0: node.state.inventory.length
                      ? node.state.inventory.join(t('llm.、 '))
                      : t('llm.无'),
                  })}
                </div>
                <div>
                  {t('llm.属性：{{p0}}', {
                    p0: Object.keys(node.state.stats).length
                      ? Object.entries(node.state.stats)
                          .map(([key, value]) => `${key} ${value}`)
                          .join(t('llm.、 '))
                      : t('llm.无'),
                  })}
                </div>
                <div>
                  {t('llm.事实：{{p0}}', {
                    p0: node.state.flags.length
                      ? node.state.flags.join(t('llm.、 '))
                      : t('llm.无'),
                  })}
                  {node.ended ? <EndTag>{t('llm.已完结')}</EndTag> : null}
                </div>
              </StatePanel>
            </>
          ) : null}
          {!node && !running ? (
            <Notice>{t('llm.还没有段落。点击开始来写开篇。')}</Notice>
          ) : null}
          {!node && !running ? (
            <Button
              type="primary"
              onClick={() => {
                void state.play({ kind: 'start' });
              }}
            >
              {t('llm.开始开篇')}
            </Button>
          ) : null}
        </Column>
      </Body>
      <Modal
        rootClassName="local-llm-modal"
        getContainer={getYunaRootPopupContainer}
        title={t('llm.修改冒险设定')}
        open={setupOpen}
        confirmLoading={editBusy}
        okText={t('llm.保存')}
        cancelText={t('llm.取消')}
        onOk={() => void saveSetup()}
        onCancel={() => setSetupOpen(false)}
      >
        <Input placeholder={t('llm.标题')} value={setupDraft.title} onChange={(e) => setSetupDraft((p) => ({ ...p, title: e.target.value }))} />
        <Input placeholder={t('llm.题材类型')} value={setupDraft.genre} onChange={(e) => setSetupDraft((p) => ({ ...p, genre: e.target.value }))} />
        <Input.TextArea rows={3} placeholder={t('llm.故事背景与前提')} value={setupDraft.premise} onChange={(e) => setSetupDraft((p) => ({ ...p, premise: e.target.value }))} />
        <Input placeholder={t('llm.主角设定')} value={setupDraft.character} onChange={(e) => setSetupDraft((p) => ({ ...p, character: e.target.value }))} />
        <Input placeholder={t('llm.基调风格')} value={setupDraft.tone} onChange={(e) => setSetupDraft((p) => ({ ...p, tone: e.target.value }))} />
        <div>
          <span>{t('llm.每次选项数')}</span>
          <InputNumber min={1} max={6} value={setupDraft.choiceCount} onChange={(v) => setSetupDraft((p) => ({ ...p, choiceCount: typeof v === 'number' ? v : 3 }))} />
        </div>
      </Modal>
      <Modal
        rootClassName="local-llm-modal"
        getContainer={getYunaRootPopupContainer}
        title={t('llm.手改当前段落')}
        open={editOpen}
        confirmLoading={editBusy}
        okText={t('llm.保存')}
        cancelText={t('llm.取消')}
        onOk={() => void saveEdit()}
        onCancel={() => setEditOpen(false)}
      >
        <Input.TextArea rows={6} value={editText} onChange={(e) => setEditText(e.target.value)} placeholder={t('llm.段落正文')} />
        <Input.TextArea rows={4} value={editChoices} onChange={(e) => setEditChoices(e.target.value)} placeholder={t('llm.选项（每行一个，留空则无选项）')} />
      </Modal>
    </Wrap>
  );
}
