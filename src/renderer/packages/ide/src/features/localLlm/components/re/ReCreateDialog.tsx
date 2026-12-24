/**
 * 新建逆向会话弹窗：标题与可选的克隆设置。
 */
import type { ReactElement } from 'react';
import { Input, Modal, Select, Switch } from 'antd';
import type { ReClone } from '../../../../../../../../shared/localLlm/re';
import { CLONE_LANGUAGES, CLONE_PIECES } from '../../../../../../../../shared/localLlm/re';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { CreateField, CreateRow } from './reWorkspaceStyled';

// 新建会话草稿
export interface ReCreateDraft {
  title: string;
  cloneOn: boolean;
  cloneTarget: string;
  cloneScope: ReClone['scope'];
  cloneOut: string;
  cloneLang: string;
  cloneDetails: string;
}

// 新建会话弹窗属性
interface ReCreateDialogProps {
  open: boolean;
  draft: ReCreateDraft;
  creating: boolean;
  onChange: (patch: Partial<ReCreateDraft>) => void;
  onOk: () => void;
  onCancel: () => void;
}

// 新建会话弹窗
export function ReCreateDialog(props: ReCreateDialogProps): ReactElement {
  const { draft } = props;
  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title="新建逆向会话"
      okText="创建"
      cancelText="取消"
      confirmLoading={props.creating}
      onOk={props.onOk}
      onCancel={props.onCancel}
      getContainer={getYunaRootPopupContainer}
    >
      <Input
        value={draft.title}
        placeholder="会话标题"
        onChange={(event) => props.onChange({ title: event.target.value })}
      />
      <CreateRow>
        <span>克隆会话（把目标重写为新代码）</span>
        <Switch checked={draft.cloneOn} onChange={(value) => props.onChange({ cloneOn: value })} />
      </CreateRow>
      {draft.cloneOn ? (
        <>
          <CreateField>
            <span>目标文件 / 文件夹</span>
            <Input
              value={draft.cloneTarget}
              placeholder="例如 C:\\apps\\tool.exe"
              onChange={(event) => props.onChange({ cloneTarget: event.target.value })}
            />
          </CreateField>
          <CreateField>
            <span>克隆范围</span>
            <Select
              value={draft.cloneScope}
              options={[
                { value: 'pieces', label: '指定部分' },
                { value: 'full', label: '整个程序' },
              ]}
              onChange={(value: ReClone['scope']) => props.onChange({ cloneScope: value })}
            />
          </CreateField>
          <CreateField>
            <span>输出目录（新代码写到那里）</span>
            <Input
              value={draft.cloneOut}
              placeholder="例如 D:\\clones\\tool"
              onChange={(event) => props.onChange({ cloneOut: event.target.value })}
            />
          </CreateField>
          <CreateField>
            <span>语言（留空 = 模型决定）</span>
            <Select
              value={draft.cloneLang}
              options={CLONE_LANGUAGES.map((lang) => ({ value: lang, label: lang || '自动' }))}
              onChange={(value: string) => props.onChange({ cloneLang: value })}
            />
          </CreateField>
          <CreateField>
            <span>要克隆的部分</span>
            <Select
              placeholder="从常见起点选择"
              allowClear
              options={CLONE_PIECES.map((piece) => ({ value: piece.text, label: piece.label }))}
              onChange={(value: string) => {
                if (value) props.onChange({ cloneDetails: value });
              }}
            />
            <Input.TextArea
              rows={3}
              value={draft.cloneDetails}
              placeholder="描述要重建的行为、格式、协议……"
              onChange={(event) => props.onChange({ cloneDetails: event.target.value })}
            />
          </CreateField>
        </>
      ) : null}
    </Modal>
  );
}
