import { useCallback, useState } from 'react';
import { Button, Input, Tag } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

/** 白名单编辑器容器 */
const EditorContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border-radius: 8px;
  background: ${Color.EdgeWhiteAlpha08};
`;

/** 提示文案 */
const Hint = styled.div`
  font-size: 12px;
  color: ${Color.TextSecondary};
`;

/** IP 列表行 */
const IpList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

/** IP 输入与添加行 */
const AddRow = styled.div`
  display: flex;
  gap: 8px;
`;

/** 校验 IPv4 格式 */
const isValidIp = (ip: string): boolean => {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return false;
  }
  return parts.every((part) => {
    const num = Number(part);
    return /^\d{1,3}$/.test(part) && num >= 0 && num <= 255;
  });
};

/** IP 白名单编辑器 */
export const IpWhitelistEditor = (props: {
  whitelist: string[];
  loading: boolean;
  onSave: (whitelist: string[]) => void;
}) => {
  /** 待添加 IP 输入 */
  const [input, setInput] = useState('');
  /** 本地白名单草稿 */
  const [draft, setDraft] = useState<string[]>(props.whitelist);
  /** 输入错误提示 */
  const [error, setError] = useState('');

  /** 添加 IP */
  const handleAdd = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed) {
      return;
    }
    if (!isValidIp(trimmed)) {
      setError('请输入合法 IPv4 地址');
      return;
    }
    setError('');
    setDraft((prev) => [...new Set([...prev, trimmed])]);
    setInput('');
  }, [input]);

  /** 删除 IP */
  const handleRemove = useCallback((ip: string) => {
    setDraft((prev) => prev.filter((item) => item !== ip));
  }, []);

  /** 保存白名单 */
  const handleSave = useCallback(() => {
    props.onSave(draft);
  }, [props, draft]);

  return (
    <EditorContainer>
      <Hint>IP 白名单（留空表示允许所有 IP 访问；仅支持 IPv4 精确匹配）</Hint>
      <AddRow>
        <Input
          placeholder="例如 192.168.1.100"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          status={error ? 'error' : undefined}
        />
        <Button onClick={handleAdd}>添加</Button>
      </AddRow>
      {error && <Hint style={{ color: Color.Error }}>{error}</Hint>}
      <IpList>
        {draft.map((ip) => (
          <Tag key={ip} closable onClose={() => handleRemove(ip)}>
            {ip}
          </Tag>
        ))}
      </IpList>
      <Button type="primary" loading={props.loading} onClick={handleSave}>
        保存白名单
      </Button>
    </EditorContainer>
  );
};
