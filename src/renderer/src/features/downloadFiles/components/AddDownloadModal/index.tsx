import React, { useState, useCallback } from 'react';
import { Tabs } from 'antd';
import { Modal } from '../../../../components/Modal';
import { UriDownloadForm } from './components/UriDownloadForm';
import { TorrentDownloadForm } from './components/TorrentDownloadForm';
import { MetalinkDownloadForm } from './components/MetalinkDownloadForm';

interface AddDownloadModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AddDownloadModal: React.FC<AddDownloadModalProps> = ({
  open,
  onClose,
  onSuccess,
}) => {
  const [activeTab, setActiveTab] = useState('uri');

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  const handleSuccess = useCallback(() => {
    onSuccess?.();
    onClose();
  }, [onSuccess, onClose]);

  const tabItems = [
    {
      key: 'uri',
      label: 'URI 下载',
      children: <UriDownloadForm onSuccess={handleSuccess} />,
    },
    {
      key: 'torrent',
      label: '种子下载',
      children: <TorrentDownloadForm onSuccess={handleSuccess} />,
    },
    {
      key: 'metalink',
      label: 'Metalink 下载',
      children: <MetalinkDownloadForm onSuccess={handleSuccess} />,
    },
  ];

  return (
    <Modal
      title="添加下载任务"
      open={open}
      onCancel={handleClose}
      destroyOnHidden
      footer={null}
      width={600}
    >
      <div style={{ width: '100%' }}>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={tabItems}
        />
      </div>
    </Modal>
  );
};

export default AddDownloadModal;