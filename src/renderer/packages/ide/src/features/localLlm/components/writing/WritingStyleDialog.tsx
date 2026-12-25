/**
 * 写作风格说明窗口：编辑 style.md，写作与检查的提示词都会带上它。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal } from 'antd';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  margin-bottom: 8px;
`;

// 行
const Row = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
`;

// 风格窗口属性
interface WritingStyleDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  style: string;
  // 保存成功后回调
  onSaved: (text: string) => void;
}

// 写作风格说明窗口
export function WritingStyleDialog(props: WritingStyleDialogProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 编辑中的文本
  const [text, setText] = useState('');
  // 保存中
  const [saving, setSaving] = useState(false);

  // 打开时复制当前风格说明
  useEffect(() => {
    if (props.open) setText(props.style);
  }, [props.open, props.style]);

  // 保存
  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await localLlmApi.writingStyleSave(props.projectId, text);
      props.onSaved(saved);
      props.onClose();
    } finally {
      setSaving(false);
    }
  }, [props, saving, text]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.写作风格')}
      footer={null}
      width={640}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Hint>{t('llm.风格说明会加入写作、改写与检查的提示词（如叙事语气、句式、用词偏好、禁忌）。')}</Hint>
      <Input.TextArea
        rows={12}
        value={text}
        placeholder={t('llm.例如：第三人称有限视角，过去时；句子短促；避免现代网络用语……')}
        onChange={(event) => setText(event.target.value)}
      />
      <Row>
        <Button onClick={props.onClose}>{t('llm.取消')}</Button>
        <Button type="primary" loading={saving} disabled={saving} onClick={() => void save()}>
          {t('llm.保存风格')}
        </Button>
      </Row>
    </Modal>
  );
}
