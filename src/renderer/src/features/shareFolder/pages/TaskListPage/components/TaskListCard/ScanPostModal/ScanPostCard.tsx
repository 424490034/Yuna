import React, { useState, useEffect } from 'react';
import styled, { keyframes, css } from 'styled-components';

interface Device {
  id: string;
  name: string;
  signalLevel: number;
  paired: boolean;
}

// 全局样式
const GlobalStyle = styled.div`
  * {
    box-sizing: border-box;
    font-family:
      Segoe UI,
      sans-serif;
  }

  body {
    background: #f3f3f3;
    margin: 0;
    padding: 20px;
  }
`;

// 动画定义
const scanningAnimation = keyframes`
  0% { opacity: 1; }
  50% { opacity: 0.5; }
  100% { opacity: 1; }
`;

const rotate = keyframes`
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
`;

// 容器组件
const Container = styled.div`
  background: white;
  border-radius: 8px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  max-width: 600px;
  margin: 0 auto;
  padding: 20px;
`;

// 头部组件
const Header = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
`;

// 扫描按钮组件
const ScanButton = styled.button<{ $scanning?: boolean }>`
  background: #0078d4;
  color: white;
  border: none;
  padding: 8px 16px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  transition: opacity 0.2s;

  ${(props) =>
    props.$scanning &&
    css`
      animation: ${scanningAnimation} 1.5s infinite;
    `}

  &:disabled {
    opacity: 0.7;
    cursor: not-allowed;
  }
`;

// 设备列表项组件
const DeviceItem = styled.li`
  display: flex;
  align-items: center;
  padding: 12px;
  border-bottom: 1px solid #eee;
  transition: background 0.2s;

  &:hover {
    background: #f8f8f8;
  }
`;

// 信号强度组件
const SignalStrength = styled.div<{ level: number }>`
  display: flex;
  align-items: center;
  margin-right: 20px;

  & > div {
    width: 6px;
    height: 6px;
    background: #ddd;
    border-radius: 50%;
    margin: 1px;

    ${(props) => css`
      &:nth-child(-n + ${props.level}) {
        background: #0078d4;
      }
    `}
  }
`;

// 加载状态组件
const LoadingText = styled.div`
  color: #666;
  text-align: center;
  padding: 20px;
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
`;

// 加载旋转图标
const LoadingSpinner = styled.div`
  width: 16px;
  height: 16px;
  border: 2px solid #666;
  border-top-color: transparent;
  border-radius: 50%;
  animation: ${rotate} 1s linear infinite;
`;

// 配对按钮组件
const PairButton = styled.button<{ paired?: boolean }>`
  background: ${(props) => (props.paired ? '#666' : '#0078d4')};
  color: white;
  border: none;
  padding: 6px 12px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: background 0.2s;
`;

// 已配对徽章组件
const PairedBadge = styled.span`
  background: #e8f4ff;
  color: #0078d4;
  font-size: 0.8em;
  padding: 2px 6px;
  border-radius: 4px;
  margin-left: 8px;
`;

export const ScanPostCard: React.FC = () => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);

  const mockDevices: Device[] = [
    { id: '1', name: '无线耳机', signalLevel: 3, paired: false },
    { id: '2', name: '智能手表', signalLevel: 2, paired: true },
    { id: '3', name: '办公室打印机', signalLevel: 1, paired: false },
    { id: '4', name: '手机', signalLevel: 3, paired: false },
  ];

  const startScanning = () => {
    if (isScanning) return;

    setIsScanning(true);
    setDevices([]);
    setScanProgress(0);

    const interval = setInterval(() => {
      setScanProgress((prev) => {
        if (prev >= 100) {
          clearInterval(interval);
          setIsScanning(false);
          return 0;
        }
        return prev + 25;
      });
    }, 500);
  };

  useEffect(() => {
    if (isScanning && scanProgress > 0) {
      const newDevice = mockDevices[scanProgress / 25 - 1];
      if (newDevice) {
        setDevices((prev) => [...prev, newDevice]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanProgress]);

  const handlePairRequest = (deviceId: string) => {
    setDevices((prevDevices) =>
      prevDevices.map((device) =>
        device.id === deviceId ? { ...device, paired: !device.paired } : device,
      ),
    );
  };

  return (
    <GlobalStyle>
      <Container>
        <Header>
          <h1>蓝牙和设备</h1>
          <ScanButton
            $scanning={isScanning}
            onClick={startScanning}
            disabled={isScanning}
          >
            {isScanning ? '扫描中...' : '扫描'}
          </ScanButton>
        </Header>

        {isScanning && (
          <LoadingText>
            <LoadingSpinner />
            <span> 正在扫描...</span>
          </LoadingText>
        )}

        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {devices.map((device) => (
            <DeviceItem key={device.id}>
              <div style={{ flexGrow: 1, marginRight: 15 }}>
                <div
                  style={{
                    fontWeight: 500,
                    marginBottom: 4,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  {device.name}
                  {device.paired && <PairedBadge>已配对</PairedBadge>}
                </div>
                <div style={{ color: '#666', fontSize: '0.9em' }}>
                  {device.paired ? '已连接' : '准备配对'}
                </div>
              </div>
              <SignalStrength level={device.signalLevel}>
                {[...Array(3)].map((_, i) => (
                  <div key={i} />
                ))}
              </SignalStrength>
              <PairButton
                paired={device.paired}
                onClick={() => handlePairRequest(device.id)}
              >
                {device.paired ? '取消配对' : '配对'}
              </PairButton>
            </DeviceItem>
          ))}
        </ul>
      </Container>
    </GlobalStyle>
  );
};
