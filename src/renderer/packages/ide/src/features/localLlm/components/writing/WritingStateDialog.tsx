/**
 * 写作状态追踪窗口：查看、新增、结束与删除场景间的状态事实（位置 / 知道 / 携带 / 状态 / 关系等）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select } from 'antd';
import styled from 'styled-components';
import type {
  WritingBibleEntry,
  WritingOutline,
  WritingStateFact,
  WritingStateKind,
} from '../../../../../../../../shared/localLlm/writing';
import {
  WRITING_STATE_KIND_LABELS,
  activeStateFacts,
} from '../../../../../../../../shared/localLlm/writingState';
import type { WritingStateChange } from '../../../../../../../../shared/localLlm/writingState';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';

// 事实行
const FactRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  overflow-wrap: anywhere;
`;

// 列表
const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
  margin: 8px 0;
`;

// 新增表单行
const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 固定宽度的字段容器
const FieldWidth = styled.div<{ $w: number }>`
  width: ${(p) => p.$w}px;
`;

// 状态事实类型选项
const KIND_OPTIONS = (Object.keys(WRITING_STATE_KIND_LABELS) as WritingStateKind[]).map(
  (value) => ({ value, label: WRITING_STATE_KIND_LABELS[value] }),
);

// 状态追踪窗口属性
interface WritingStateDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  state: WritingStateFact[];
  bible: WritingBibleEntry[];
  outline: WritingOutline;
  currentSceneId: string | null;
  onChanged: () => void;
}

// 写作状态追踪窗口
export function WritingStateDialog(props: WritingStateDialogProps): ReactElement {
  const [facts, setFacts] = useState<WritingStateFact[]>([]);
  const [entity, setEntity] = useState('');
  const [kind, setKind] = useState<WritingStateKind>('location');
  const [value, setValue] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  // 模型建议的状态变化
  const [proposals, setProposals] = useState<WritingStateChange[]>([]);
  // 正在提取建议
  const [suggesting, setSuggesting] = useState(false);

  // 打开时复制事实
  useEffect(() => {
    if (!props.open) return;
    setFacts(props.state);
    setEntity(props.bible[0]?.id ?? '');
    setKind('location');
    setValue('');
    setAbout('');
    setProposals([]);
  }, [props.open, props.state, props.bible]);

  // 名称查找
  const names = useMemo(
    () => new Map(props.bible.map((entry) => [entry.id, entry.name])),
    [props.bible],
  );
  // 当前场景生效的事实
  const activeIds = useMemo(
    () =>
      new Set(
        props.currentSceneId
          ? activeStateFacts(facts, props.outline, props.currentSceneId).map((fact) => fact.id)
          : [],
      ),
    [facts, props.outline, props.currentSceneId],
  );

  // 新增事实
  const handleAdd = useCallback(async () => {
    if (busy || !entity || !value.trim() || !props.currentSceneId) return;
    setBusy(true);
    try {
      const fact = await localLlmApi.writingStateAdd(props.projectId, {
        entity,
        kind,
        value: value.trim(),
        about: kind === 'relationship' ? about || null : null,
        from: props.currentSceneId,
        until: null,
      });
      setFacts((previous) => [...previous, fact]);
      setValue('');
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }, [about, busy, entity, kind, props, value]);

  // 结束事实
  const handleEnd = useCallback(
    async (fact: WritingStateFact) => {
      if (busy || !props.currentSceneId) return;
      setBusy(true);
      try {
        await localLlmApi.writingStateEnd(props.projectId, fact.id, props.currentSceneId);
        setFacts((previous) =>
          previous.map((item) =>
            item.id === fact.id ? { ...item, until: props.currentSceneId } : item,
          ),
        );
        props.onChanged();
      } finally {
        setBusy(false);
      }
    },
    [busy, props],
  );

  // 删除事实
  const handleDelete = useCallback(
    async (fact: WritingStateFact) => {
      if (busy) return;
      setBusy(true);
      try {
        await localLlmApi.writingStateDelete(props.projectId, fact.id);
        setFacts((previous) => previous.filter((item) => item.id !== fact.id));
        props.onChanged();
      } finally {
        setBusy(false);
      }
    },
    [busy, props],
  );

  const bibleOptions = props.bible.map((entry) => ({ value: entry.id, label: entry.name }));

  // 从当前场景提取状态变化建议
  const suggest = useCallback(async () => {
    const sceneId = props.currentSceneId;
    if (suggesting || !sceneId) return;
    setSuggesting(true);
    try {
      setProposals(await localLlmApi.writingStateUpdateSuggest(props.projectId, sceneId));
    } catch {
      setProposals([]);
    } finally {
      setSuggesting(false);
    }
  }, [props.currentSceneId, props.projectId, suggesting]);

  // 应用一条状态变化建议
  const applyProposal = useCallback(
    async (change: WritingStateChange) => {
      const sceneId = props.currentSceneId;
      if (busy || !sceneId) return;
      setBusy(true);
      try {
        if (change.op === 'add') {
          const entry = props.bible.find(
            (item) => item.name.toLowerCase() === change.entity.toLowerCase(),
          );
          const aboutEntry = change.about
            ? props.bible.find(
                (item) => item.name.toLowerCase() === (change.about ?? '').toLowerCase(),
              )
            : undefined;
          const fact = await localLlmApi.writingStateAdd(props.projectId, {
            entity: entry?.id ?? change.entity,
            kind: change.kind,
            value: change.value,
            about: aboutEntry?.id ?? change.about,
            from: sceneId,
            until: null,
          });
          setFacts((previous) => [...previous, fact]);
        } else {
          await localLlmApi.writingStateEnd(props.projectId, change.factId, sceneId);
          setFacts((previous) =>
            previous.map((item) =>
              item.id === change.factId ? { ...item, until: sceneId } : item,
            ),
          );
        }
        setProposals((previous) => previous.filter((item) => item !== change));
        props.onChanged();
      } finally {
        setBusy(false);
      }
    },
    [busy, props],
  );

  // 一键应用全部建议（顺序回写台账）
  const applyAll = useCallback(async () => {
    const sceneId = props.currentSceneId;
    if (busy || !sceneId || proposals.length === 0) return;
    setBusy(true);
    try {
      for (const change of [...proposals]) {
        if (change.op === 'add') {
          const entry = props.bible.find(
            (item) => item.name.toLowerCase() === change.entity.toLowerCase(),
          );
          const aboutEntry = change.about
            ? props.bible.find(
                (item) => item.name.toLowerCase() === (change.about ?? '').toLowerCase(),
              )
            : undefined;
          const fact = await localLlmApi.writingStateAdd(props.projectId, {
            entity: entry?.id ?? change.entity,
            kind: change.kind,
            value: change.value,
            about: aboutEntry?.id ?? change.about,
            from: sceneId,
            until: null,
          });
          setFacts((previous) => [...previous, fact]);
        } else {
          await localLlmApi.writingStateEnd(props.projectId, change.factId, sceneId);
          setFacts((previous) =>
            previous.map((item) =>
              item.id === change.factId ? { ...item, until: sceneId } : item,
            ),
          );
        }
        setProposals((previous) => previous.filter((item) => item !== change));
      }
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }, [busy, proposals, props]);

  return (
    <Modal
      open={props.open}
      title="状态追踪"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Hint>状态事实按场景生效：从某个场景开始为真，可以结束于某个场景。写作提示词会带上当前场景生效的事实。</Hint>
      <Row>
        <Button
          size="small"
          loading={suggesting}
          disabled={suggesting || busy || !props.currentSceneId}
          onClick={() => void suggest()}
        >
          从本场景提取状态变化
        </Button>
      </Row>
      {proposals.length > 0 ? (
        <List>
          <Row>
            <Button
              size="small"
              type="primary"
              loading={busy}
              disabled={busy}
              onClick={() => void applyAll()}
            >
              全部应用（{proposals.length}）
            </Button>
          </Row>
          {proposals.map((change, index) => (
            <FactRow key={`${change.op}-${index}`}>
              <span>
                {change.op === 'add'
                  ? `新增：${change.entity} · ${WRITING_STATE_KIND_LABELS[change.kind]} · ${change.value}`
                  : `结束：${change.factId}${change.reason ? `（${change.reason}）` : ''}`}
              </span>
              <Button size="small" disabled={busy} onClick={() => void applyProposal(change)}>
                应用
              </Button>
            </FactRow>
          ))}
        </List>
      ) : null}
      <List>
        {facts.length === 0 ? (
          <Hint>还没有状态事实。</Hint>
        ) : (
          facts.map((fact) => (
            <FactRow key={fact.id}>
              <span>
                {names.get(fact.entity) ?? fact.entity} · {WRITING_STATE_KIND_LABELS[fact.kind]} ·{' '}
                {fact.value}
                {fact.until ? '（已结束）' : activeIds.has(fact.id) ? '（当前生效）' : ''}
              </span>
              {!fact.until && activeIds.has(fact.id) ? (
                <Button size="small" disabled={busy} onClick={() => void handleEnd(fact)}>
                  结束于当前场景
                </Button>
              ) : null}
              <Button size="small" danger disabled={busy} onClick={() => void handleDelete(fact)}>
                删除
              </Button>
            </FactRow>
          ))
        )}
      </List>
      <Row>
        <FieldWidth $w={160}>
          <Select
            value={entity || undefined}
            placeholder="设定条目"
            options={bibleOptions}
            disabled={busy}
            onChange={(value: string) => setEntity(value)}
          />
        </FieldWidth>
        <FieldWidth $w={110}>
          <Select
            value={kind}
            options={KIND_OPTIONS}
            disabled={busy}
            onChange={(value: WritingStateKind) => setKind(value)}
          />
        </FieldWidth>
        {kind === 'relationship' ? (
          <FieldWidth $w={140}>
            <Select
              value={about || undefined}
              placeholder="对象"
              options={bibleOptions}
              disabled={busy}
              onChange={(value: string) => setAbout(value)}
            />
          </FieldWidth>
        ) : null}
        <FieldWidth $w={200}>
          <Input
            value={value}
            placeholder="状态值（单行）"
            disabled={busy}
            onChange={(event) => setValue(event.target.value)}
          />
        </FieldWidth>
        <Button
          type="primary"
          loading={busy}
          disabled={busy || !entity || !value.trim() || !props.currentSceneId}
          onClick={() => void handleAdd()}
        >
          新增事实
        </Button>
      </Row>
      {!props.currentSceneId ? <Hint>请先选择一个场景。</Hint> : null}
    </Modal>
  );
}
