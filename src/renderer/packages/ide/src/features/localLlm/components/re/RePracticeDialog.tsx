/**
 * RE 练习窗口：设置 training kit 目录，列出练习任务，输入答案并评分，可从任务开始一个会话。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal } from 'antd';
import styled from 'styled-components';
import type {
  RePracticeInfo,
  RePracticeTask,
} from '../../../../../../../../shared/localLlm/rePractice';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 6px 0;
`;

// 任务卡片
const TaskCard = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 8px 10px;
  margin-bottom: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 任务提示
const Prompt = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  white-space: pre-wrap;
`;

// 次要文字
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 练习窗口属性
interface RePracticeDialogProps {
  open: boolean;
  onClose: () => void;
  // 从任务开始会话
  onStartTask: (task: RePracticeTask, target: string) => void;
}

// RE 练习窗口
export function RePracticeDialog(props: RePracticeDialogProps): ReactElement {
  // kit 目录
  const [kitDir, setKitDir] = useState('');
  // 练习信息
  const [info, setInfo] = useState<RePracticeInfo | null>(null);
  // 各任务的答案
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // 各任务的评分结果
  const [grades, setGrades] = useState<Record<string, string>>({});
  // 忙碌
  const [busy, setBusy] = useState(false);

  // 打开时读取设置与练习列表
  useEffect(() => {
    if (!props.open) return;
    setGrades({});
    setAnswers({});
    void localLlmApi
      .reSettingsGet()
      .then((settings) => setKitDir(settings.kitDir))
      .catch(() => undefined);
    void localLlmApi
      .rePracticeList()
      .then(setInfo)
      .catch(() => setInfo({ sets: [], tasks: [], error: '无法读取练习列表' }));
  }, [props.open]);

  // 保存 kit 目录并重新读取
  const saveKitDir = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await localLlmApi.reSettingsSave({ kitDir });
      setInfo(await localLlmApi.rePracticeList());
    } catch {
      setInfo({ sets: [], tasks: [], error: '无法保存设置' });
    } finally {
      setBusy(false);
    }
  }, [busy, kitDir]);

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
            ? '✓ 正确'
            : `✗ 未通过（预期答案：${result.expected}）`,
        }));
      } catch {
        setGrades((previous) => ({ ...previous, [task.id]: '评分失败' }));
      } finally {
        setBusy(false);
      }
    },
    [answers, busy],
  );

  return (
    <Modal
      open={props.open}
      title="RE 练习（training kit）"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Field>
        <span>training kit 目录（含 build/tasks.jsonl 与 build/bin/&lt;task id&gt;/）</span>
        <Row>
          <Input
            value={kitDir}
            placeholder="例如 D:\\re-training-kit"
            onChange={(event) => setKitDir(event.target.value)}
          />
          <Button loading={busy} disabled={busy} onClick={() => void saveKitDir()}>
            保存并读取任务
          </Button>
        </Row>
      </Field>
      {info?.error ? <Hint>{info.error}</Hint> : null}
      {info && info.tasks.length > 0 ? (
        <>
          <Hint>共 {info.tasks.length} 个练习任务</Hint>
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
                  placeholder="你的答案"
                  onChange={(event) =>
                    setAnswers((previous) => ({ ...previous, [task.id]: event.target.value }))
                  }
                />
                <Button size="small" loading={busy} disabled={busy} onClick={() => void grade(task)}>
                  评分
                </Button>
                <Button
                  size="small"
                  onClick={() =>
                    props.onStartTask(task, `${kitDir}\\build\\bin\\${task.id}\\${task.binary}`)
                  }
                >
                  开始会话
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
