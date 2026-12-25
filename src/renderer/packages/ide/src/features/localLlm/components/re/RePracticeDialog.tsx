/**
 * RE 练习窗口：设置 training kit 目录，列出练习任务，输入答案并评分，可从任务开始一个会话。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select } from 'antd';
import type {
  RePracticeInfo,
  RePracticeTask,
  ReSettings,
} from '../../../../../../../../shared/localLlm/rePractice';
import type { ReBatchStatus } from '../../../../../../../../shared/localLlm/reBatch';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { Field, Row, PoolWrap, TaskCard, Prompt, Hint } from './rePracticeDialogStyled';

// 练习窗口属性
interface RePracticeDialogProps {
  open: boolean;
  onClose: () => void;
  // 从任务开始会话
  onStartTask: (task: RePracticeTask, target: string) => void;
}

// RE 练习窗口
export function RePracticeDialog(props: RePracticeDialogProps): ReactElement {
  // 本地模型窗口翻译函数
  const t = useLocalLlmT();
  // RE 设置
  const [settings, setSettings] = useState<ReSettings>({
    kitDir: '',
    maxToolRounds: 12,
    modelId: '',
    skills: true,
    skillsDir: '',
    poolModelIds: [],
  });
  // 池模型选项
  const [modelChoices, setModelChoices] = useState<{ id: string; name: string }[]>([]);
  // 练习信息
  const [info, setInfo] = useState<RePracticeInfo | null>(null);
  // 各任务的答案
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // 各任务的评分结果
  const [grades, setGrades] = useState<Record<string, string>>({});
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 批量运行状态
  const [batch, setBatch] = useState<ReBatchStatus | null>(null);
  // 并行车道数
  const [lanes, setLanes] = useState(1);
  // 停止请求发送中
  const [stopping, setStopping] = useState(false);

  // 打开时读取设置与练习列表
  useEffect(() => {
    if (!props.open) return;
    setGrades({});
    setAnswers({});
    void localLlmApi
      .reSettingsGet()
      .then((loaded) => setSettings({ ...loaded, poolModelIds: loaded.poolModelIds ?? [] }))
      .catch(() => undefined);
    void localLlmApi
      .rePracticeList()
      .then(setInfo)
      .catch(() => setInfo({ sets: [], tasks: [], error: t('llm.无法读取练习列表') }));
    void Promise.all([
      localLlmApi.adventureModels().catch(() => []),
      localLlmApi
        .cloudState()
        .then((state) =>
          state.providers.flatMap((provider) =>
            provider.models
              .filter((model) => model.selected && model.available)
              .map((model) => ({
                id: model.key,
                name: `${model.displayName}（${provider.name}）`,
              })),
          ),
        )
        .catch(() => []),
      localLlmApi
        .remoteTunnelList()
        .then((list) =>
          list
            .filter((tunnel) => tunnel.status === 'ready')
            .map((tunnel) => ({
              id: `vast/${tunnel.name}`,
              name: t('llm.{{p0}}（租用实例）', { p0: tunnel.name }),
            })),
        )
        .catch(() => []),
    ])
      .then(([local, cloud, remote]) =>
        setModelChoices([
          ...local.map((model) => ({ id: model.id, name: model.name })),
          ...cloud,
          ...remote,
        ]),
      )
      .catch(() => undefined);
  }, [props.open, t]);

  // 打开时读取批量状态
  useEffect(() => {
    if (!props.open) return;
    void localLlmApi
      .reBatchStatus()
      .then(setBatch)
      .catch(() => undefined);
  }, [props.open]);

  // 运行中轮询批量状态
  useEffect(() => {
    if (!batch?.running) return;
    const timer = setInterval(() => {
      void localLlmApi
        .reBatchStatus()
        .then(setBatch)
        .catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [batch]);

  // 批量启动在途锁与状态
  const batchStartingRef = useRef(false);
  const [batchStarting, setBatchStarting] = useState(false);
  // 开始批量运行
  const startBatch = useCallback(async () => {
    if (batchStartingRef.current) return;
    batchStartingRef.current = true;
    setBatchStarting(true);
    try {
      // 先保存当前设置（含池模型选择），确保后端批量运行读取到最新设置
      await localLlmApi.reSettingsSave(settings);
      setBatch(await localLlmApi.reBatchStart(undefined, lanes));
    } catch {
      setBatch({
        running: false,
        total: 0,
        done: 0,
        results: [],
        currentTaskIds: [],
        lanes: 1,
        stopping: false,
        error: t('llm.无法开始批量运行'),
      });
    } finally {
      batchStartingRef.current = false;
      setBatchStarting(false);
    }
  }, [lanes, settings, t]);

  // 停止批量运行
  const stopBatch = useCallback(async () => {
    if (stopping) return;
    setStopping(true);
    try {
      setBatch(await localLlmApi.reBatchStop());
    } catch {
      setBatch((previous) => (previous ? { ...previous, stopping: true } : previous));
    } finally {
      setStopping(false);
    }
  }, [stopping]);

  // 保存 kit 目录并重新读取
  const saveKitDir = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await localLlmApi.reSettingsSave(settings);
      setInfo(await localLlmApi.rePracticeList());
    } catch {
      setInfo({ sets: [], tasks: [], error: t('llm.无法保存设置') });
    } finally {
      setBusy(false);
    }
  }, [busy, settings, t]);

  // 评分
  const grade = useCallback(
    async (task: RePracticeTask) => {
      if (busy) return;
      setBusy(true);
      try {
        const result = await localLlmApi.rePracticeGrade(task.id, answers[task.id] ?? '');
        setGrades((previous) => ({
          ...previous,
          [task.id]: result.passed
            ? t('llm.✓ 正确')
            : t('llm.✗ 未通过（预期答案：{{p0}}）', { p0: result.expected }),
        }));
      } catch {
        setGrades((previous) => ({ ...previous, [task.id]: t('llm.评分失败') }));
      } finally {
        setBusy(false);
      }
    },
    [answers, busy, t],
  );

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.RE 练习（training kit）')}
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Field>
        <span>
          {t('llm.training kit 目录（含 build/tasks.jsonl 与 build/bin/<task id>/）')}
        </span>
        <Row>
          <Input
            value={settings.kitDir}
            placeholder={t('llm.例如 D:\\\\re-training-kit')}
            onChange={(event) =>
              setSettings((previous) => ({ ...previous, kitDir: event.target.value }))
            }
          />
          <Button loading={busy} disabled={busy} onClick={() => void saveKitDir()}>
            {t('llm.保存并读取任务')}
          </Button>
        </Row>
      </Field>
      {info?.error ? <Hint>{info.error}</Hint> : null}
      {info && info.tasks.length > 0 ? (
        <>
          <Hint>{t('llm.共 {{p0}} 个练习任务', { p0: info.tasks.length })}</Hint>
          <Row>
            <Button
              loading={Boolean(batch?.running) || batchStarting}
              disabled={Boolean(batch?.running) || batchStarting}
              onClick={() => void startBatch()}
            >
              {t('llm.批量运行全部任务')}
            </Button>
            <PoolWrap>
              <Select
                mode="multiple"
                size="small"
                allowClear
                placeholder={t('llm.池模型（留空=默认模型）')}
                value={settings.poolModelIds ?? []}
                options={modelChoices.map((model) => ({ value: model.id, label: model.name }))}
                onChange={(value: string[]) =>
                  setSettings((previous) => ({ ...previous, poolModelIds: value.slice(0, 8) }))
                }
              />
            </PoolWrap>
            {!batch?.running ? (
              <InputNumber
                size="small"
                min={1}
                max={8}
                value={lanes}
                onChange={(value) => setLanes(typeof value === 'number' ? value : 1)}
              />
            ) : null}
            {batch?.running ? (
              <Button size="small" loading={stopping} disabled={stopping} onClick={() => void stopBatch()}>
                {t('llm.停止批量')}
              </Button>
            ) : null}
            {batch ? (
              <Hint>
                {t('llm.批量：{{p0}}/{{p1}}', { p0: batch.done, p1: batch.total })}
                {batch.running && batch.currentTaskIds.length
                  ? ` · ${t('llm.在跑 {{p0}}', { p0: batch.currentTaskIds.join(', ') })}`
                  : ''}
                {batch.stopping ? ` · ${t('llm.停止中')}` : ''}
              </Hint>
            ) : null}
          </Row>
          {batch?.error ? <Hint>{batch.error}</Hint> : null}
          {batch?.results.map((result) => (
            <Hint key={result.taskId}>
              {t('llm.{{p0}}：{{p1}}', {
                p0: result.taskId,
                p1: result.passed ? t('llm.✓ 通过') : t('llm.✗ 未通过'),
              })}
              {result.answer ? ` · ${t('llm.答案 {{p0}}', { p0: result.answer })}` : ''}
              {result.modelId ? ` · ${result.modelId}` : ''}
              {result.error ? ` · ${result.error}` : ''}
            </Hint>
          ))}
          {info.tasks.map((task) => (
            <TaskCard key={task.id}>
              <Hint>
                {task.id} · {task.family} · {task.tier}
              </Hint>
              <Prompt>{task.prompt}</Prompt>
              <Row>
                <Input
                  size="small"
                  value={answers[task.id] ?? ''}
                  placeholder={t('llm.你的答案')}
                  onChange={(event) =>
                    setAnswers((previous) => ({ ...previous, [task.id]: event.target.value }))
                  }
                />
                <Button size="small" loading={busy} disabled={busy} onClick={() => void grade(task)}>
                  {t('llm.评分')}
                </Button>
                <Button
                  size="small"
                  onClick={() =>
                    props.onStartTask(
                      task,
                      `${task.setDir ?? `${settings.kitDir}\\build`}\\bin\\${task.id}\\${task.binary}`,
                    )
                  }
                >
                  {t('llm.开始会话')}
                </Button>
              </Row>
              {grades[task.id] ? <Hint>{grades[task.id]}</Hint> : null}
            </TaskCard>
          ))}
        </>
      ) : null}
    </Modal>
  );
}
