/**
 * 写作设定集窗口：管理角色 / 地点 / 背景等设定条目（名称、类型、别名、触发词、优先级、正文）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select, Switch } from 'antd';
import styled from 'styled-components';
import type {
  WritingBibleEntry,
  WritingBibleKind,
} from '../../../../../../../../shared/localLlm/writing';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../yuna/utils/yunaPopupContainer';

// 固定宽度的类型选择器容器
const KindSelectWrap = styled.div`
  width: 120px;
`;

// 左右布局
const Layout = styled.div`
  display: flex;
  gap: 12px;
  min-height: 320px;
`;

// 左侧列表
const List = styled.div`
  width: 200px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 420px;
  overflow-y: auto;
`;

// 列表项
const ListItem = styled.button<{ $active: boolean }>`
  border: none;
  text-align: left;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: var(--void-radius-sm);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textPrimary)};
  font-size: var(--void-font-size-xs);
`;

// 右侧表单
const Form = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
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

// 行
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 设定条目类型选项
const KIND_OPTIONS: { value: WritingBibleKind; label: string }[] = [
  { value: 'character', label: '角色' },
  { value: 'place', label: '地点' },
  { value: 'lore', label: '背景' },
  { value: 'other', label: '其他' },
];

// 设定集窗口属性
interface WritingBibleDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 项目 ID
  projectId: string;
  // 当前设定条目
  bible: WritingBibleEntry[];
  // 变更后通知
  onChanged: () => void;
}

// 写作设定集窗口
export function WritingBibleDialog(props: WritingBibleDialogProps): ReactElement {
  // 条目列表
  const [entries, setEntries] = useState<WritingBibleEntry[]>([]);
  // 选中条目 id
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 名称
  const [name, setName] = useState('');
  // 类型
  const [kind, setKind] = useState<WritingBibleKind>('character');
  // 别名文本
  const [aliases, setAliases] = useState('');
  // 触发词文本
  const [triggers, setTriggers] = useState('');
  // 优先级
  const [priority, setPriority] = useState(50);
  // 总是带上
  const [always, setAlways] = useState(false);
  // 正文
  const [body, setBody] = useState('');
  // 新条目名称
  const [newName, setNewName] = useState('');
  // 新条目类型
  const [newKind, setNewKind] = useState<WritingBibleKind>('character');
  // 保存中
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 辅助生成中
  const [assistBusy, setAssistBusy] = useState(false);
  // 描述备选
  const [options, setOptions] = useState<string[] | null>(null);
  // 建议条目卡片
  const [cards, setCards] = useState<{ name: string; line: string }[] | null>(null);

  // 选中条目
  const selected = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );

  // 把选中条目载入表单
  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setKind(selected.kind);
    setAliases(selected.aliases.join(', '));
    setTriggers(selected.triggers.join(', '));
    setPriority(selected.priority);
    setAlways(selected.always);
    setBody(selected.body);
  }, [selected]);

  // 打开时复制条目并选中第一个
  useEffect(() => {
    if (!props.open) return;
    setEntries(props.bible);
    setSelectedId(props.bible[0]?.id ?? null);
    setMessage(null);
    setNewName('');
  }, [props.open, props.bible]);

  // 新建条目
  const handleCreate = useCallback(async () => {
    if (!newName.trim() || busy) return;
    setBusy(true);
    try {
      const created = await localLlmApi.writingBibleCreate(
        props.projectId,
        newName.trim(),
        newKind,
      );
      setEntries((previous) => [...previous, created]);
      setSelectedId(created.id);
      setNewName('');
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }, [busy, newKind, newName, props]);

  // 保存选中条目
  const handleSave = useCallback(async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const saved = await localLlmApi.writingBibleSave(props.projectId, {
        ...selected,
        name: name.trim() || selected.name,
        kind,
        aliases: aliases
          .split(/[,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
        triggers: triggers
          .split(/[,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
        priority,
        always,
        body,
      });
      setEntries((previous) =>
        previous.map((entry) => (entry.id === saved.id ? saved : entry)),
      );
      setMessage('已保存');
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }, [aliases, always, body, busy, kind, name, priority, props, selected, triggers]);

  // 删除选中条目
  const handleDelete = useCallback(async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await localLlmApi.writingBibleDelete(props.projectId, selected.id);
      setEntries((previous) => previous.filter((entry) => entry.id !== selected.id));
      setSelectedId((previous) =>
        previous === selected.id ? (entries[0]?.id ?? null) : previous,
      );
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }, [busy, entries, props, selected]);

  // 生成三种描述备选
  const handleOptions = useCallback(async () => {
    if (!selected || assistBusy) return;
    setAssistBusy(true);
    try {
      const result = await localLlmApi.writingAssist({
        projectId: props.projectId,
        kind: 'options',
        entryId: selected.id,
      });
      setOptions(result.options ?? []);
      if ((result.options ?? []).length === 0) setMessage('模型没有给出可用的备选');
    } catch {
      setMessage('辅助生成失败');
    } finally {
      setAssistBusy(false);
    }
  }, [assistBusy, props.projectId, selected]);

  // 按故事建议新条目
  const handleSuggest = useCallback(async () => {
    if (assistBusy) return;
    setAssistBusy(true);
    try {
      const result = await localLlmApi.writingAssist({
        projectId: props.projectId,
        kind: 'suggest',
        entryKind: newKind,
      });
      setCards(result.cards ?? []);
      if ((result.cards ?? []).length === 0) setMessage('模型没有给出建议条目');
    } catch {
      setMessage('辅助生成失败');
    } finally {
      setAssistBusy(false);
    }
  }, [assistBusy, newKind, props.projectId]);

  // 按建议新建条目并带上说明
  const addCard = useCallback(
    async (card: { name: string; line: string }) => {
      if (busy) return;
      setBusy(true);
      try {
        const created = await localLlmApi.writingBibleCreate(props.projectId, card.name, newKind);
        const saved = await localLlmApi.writingBibleSave(props.projectId, { ...created, body: card.line });
        setEntries((previous) => [...previous.filter((item) => item.id !== saved.id), saved]);
        setSelectedId(saved.id);
        setCards((previous) => (previous ?? []).filter((item) => item.name !== card.name));
        props.onChanged();
      } catch {
        setMessage('加入失败');
      } finally {
        setBusy(false);
      }
    },
    [busy, newKind, props],
  );

  return (
    <Modal
      open={props.open}
      title="设定集"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Row>
        <Input
          value={newName}
          placeholder="新设定条目名称"
          disabled={busy}
          onChange={(event) => setNewName(event.target.value)}
        />
        <KindSelectWrap>
          <Select
            value={newKind}
            options={KIND_OPTIONS}
            disabled={busy}
            onChange={(value: WritingBibleKind) => setNewKind(value)}
          />
        </KindSelectWrap>
        <Button
          loading={busy}
          disabled={busy || !newName.trim()}
          onClick={() => void handleCreate()}
        >
          新建条目
        </Button>
      </Row>
      <Row>
        <Button size="small" loading={assistBusy} disabled={assistBusy} onClick={() => void handleSuggest()}>
          按故事建议条目
        </Button>
        {cards && cards.length === 0 ? <Hint>没有给出建议。</Hint> : null}
      </Row>
      {(cards ?? []).map((card) => (
        <Row key={card.name}>
          <span>{card.name}：{card.line}</span>
          <Button size="small" disabled={busy} onClick={() => void addCard(card)}>
            加入
          </Button>
        </Row>
      ))}
      <Layout>
        <List>
          {entries.map((entry) => (
            <ListItem
              key={entry.id}
              type="button"
              $active={entry.id === selectedId}
              onClick={() => setSelectedId(entry.id)}
            >
              {entry.name}（{entry.kind}）
            </ListItem>
          ))}
        </List>
        {selected ? (
          <Form>
            <Field>
              <span>名称</span>
              <Input value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Row>
              <Field>
                <span>类型</span>
                <Select
                  value={kind}
                  options={KIND_OPTIONS}
                  onChange={(value: WritingBibleKind) => setKind(value)}
                />
              </Field>
              <Field>
                <span>优先级（0–100）</span>
                <InputNumber
                  value={priority}
                  min={0}
                  max={100}
                  onChange={(value) => setPriority(typeof value === 'number' ? value : 50)}
                />
              </Field>
              <Field>
                <span>每次请求都带上</span>
                <Switch checked={always} onChange={setAlways} />
              </Field>
            </Row>
            <Field>
              <span>别名（逗号分隔）</span>
              <Input value={aliases} onChange={(event) => setAliases(event.target.value)} />
            </Field>
            <Field>
              <span>触发词（逗号分隔）</span>
              <Input value={triggers} onChange={(event) => setTriggers(event.target.value)} />
            </Field>
            <Field>
              <span>正文</span>
              <Input.TextArea
                rows={6}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </Field>
            <Row>
              <Button size="small" loading={assistBusy} disabled={assistBusy} onClick={() => void handleOptions()}>
                三种描述备选
              </Button>
            </Row>
            {(options ?? []).map((option, index) => (
              <Row key={`${index}-${option.slice(0, 12)}`}>
                <span>{option}</span>
                <Button size="small" onClick={() => { setBody(option); setOptions(null); }}>
                  采用
                </Button>
              </Row>
            ))}
            {selected.problems.length > 0 ? (
              <Hint>{selected.problems.join(' ')}</Hint>
            ) : null}
            <Row>
              <Button
                type="primary"
                loading={busy}
                disabled={busy}
                onClick={() => void handleSave()}
              >
                保存条目
              </Button>
              <Button danger loading={busy} disabled={busy} onClick={() => void handleDelete()}>
                删除条目
              </Button>
              {message ? <Hint>{message}</Hint> : null}
            </Row>
          </Form>
        ) : (
          <Hint>还没有设定条目。输入名称新建一个。</Hint>
        )}
      </Layout>
    </Modal>
  );
}
