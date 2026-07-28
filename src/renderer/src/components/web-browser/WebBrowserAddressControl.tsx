import { useState, useCallback, type KeyboardEvent } from 'react';
import { Input } from 'antd';
import { parseWebBrowserAddress } from '../../../../shared/openclaw/web-browser';
import { LoadingOutlined, SafetyOutlined } from '@ant-design/icons';

interface WebBrowserAddressControlProps {
  currentUrl: string;
  isLoading: boolean;
  onNavigate: (url: string) => void;
}

export const WebBrowserAddressControl = ({
  currentUrl,
  isLoading,
  onNavigate,
}: WebBrowserAddressControlProps) => {
  const [value, setValue] = useState(currentUrl);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        const result = parseWebBrowserAddress(value);
        onNavigate(result.url);
      }
    },
    [value, onNavigate],
  );

  return (
    <Input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={handleKeyDown}
      prefix={isLoading ? <LoadingOutlined /> : <SafetyOutlined />}
      placeholder="输入网址..."
      variant="borderless"
      style={{ flex: 1 }}
    />
  );
};