// info 在线向量模型管理抽屉（列表 / 新增 / 编辑 / 删除 / 连通性测试）
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Empty, Popconfirm, Spin, Tag, message } from 'antd';
import {
  ApiOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import {
  useVectorModelDelete,
  useVectorModelList,
  useVectorModelTest,
} from '../../../apis/vectorModel';
import type { VectorModelConfig } from '../../../apis/knowledgeTypes';
import { VectorModelFormDialog } from './VectorModelFormDialog';
import { VECTOR_PROTOCOL_DISPLAY, VECTOR_PURPOSE_DISPLAY } from './knowledgeUi';

/** 向量模型管理入参 */
interface VectorModelManagerProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
}

/** 向量模型管理抽屉 */
export function VectorModelManager(props: VectorModelManagerProps) {
  const { open, onClose } = props;
  const [models, setModels] = useState<VectorModelConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<VectorModelConfig | undefined>();
  const [, fetchModels] = useVectorModelList();
  const [, deleteModel] = useVectorModelDelete();
  const [, testModel] = useVectorModelTest();
  const fetchRef = useRef(fetchModels);
  fetchRef.current = fetchModels;
  const testRef = useRef(testModel);
  testRef.current = testModel;

  /** 加载列表 */
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchRef.current({ data: undefined });
      setModels(result?.data ?? []);
    } catch {
      setModels([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [load, open]);

  /** 打开新增 */
  const openCreate = useCallback(() => {
    setEditing(undefined);
    setFormOpen(true);
  }, []);

  /** 打开编辑 */
  const openEdit = useCallback((model: VectorModelConfig) => {
    setEditing(model);
    setFormOpen(true);
  }, []);

  /** 删除 */
  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteModel({ data: { id } });
        message.success('向量模型已删除');
        await load();
      } catch {
        message.error('删除失败');
      }
    },
    [deleteModel, load],
  );

  /** 连通性测试 */
  const test = useCallback(
    async (model: VectorModelConfig) => {
      setTestingId(model.id);
      try {
        const result = await testRef.current({
          data: {
            id: model.id,
            baseUrl: model.baseUrl,
            apiKey: model.apiKey,
            modelId: model.modelId,
          },
        });
        if (result?.data?.success) message.success(result.data.message);
        else message.warning(result?.data?.message || '连通性测试失败');
        await load();
      } catch {
        message.error('连通性测试请求失败');
      } finally {
        setTestingId(null);
      }
    },
    [load],
  );

  return (
    <>
      <SettingsOverlayDrawer
        title="在线向量模型管理"
        open={open}
        onClose={onClose}
        size={560}
        rootClassName="ref-kb-drawer"
        extra={
          <div className="ref-kb-drawer-actions">
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新增
            </Button>
          </div>
        }
      >
        <Spin spinning={loading}>
          {models.length === 0 && !loading ? (
            <Empty description="暂无向量模型配置" image={Empty.PRESENTED_IMAGE_SIMPLE}>
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                新增向量模型
              </Button>
            </Empty>
          ) : (
            <div className="ref-kb-vector-list">
              {models.map((model) => {
                const protocol = VECTOR_PROTOCOL_DISPLAY[model.protocol];
                const purpose = VECTOR_PURPOSE_DISPLAY[model.purpose];
                return (
                  <div key={model.id} className="ref-kb-vector-card">
                    <div className="ref-kb-vector-head">
                      <div>
                        <div className="ref-kb-vector-name">{model.name}</div>
                        <div className="ref-kb-vector-meta">
                          <Tag>{model.modelId}</Tag>
                          <Tag className={protocol.className}>{protocol.label}</Tag>
                          <Tag className={purpose.className}>{purpose.label}</Tag>
                        </div>
                      </div>
                      <div className="ref-kb-vector-actions">
                        <Button
                          size="small"
                          icon={<ApiOutlined />}
                          loading={testingId === model.id}
                          onClick={() => void test(model)}
                        />
                        <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(model)} />
                        <Popconfirm
                          title="确定删除该向量模型配置？"
                          description="删除后引用该模型的知识库将无法使用向量搜索。"
                          okText="删除"
                          cancelText="取消"
                          okButtonProps={{ danger: true }}
                          getPopupContainer={getYunaRootPopupContainer}
                          onConfirm={() => void remove(model.id)}
                        >
                          <Button size="small" danger icon={<DeleteOutlined />} />
                        </Popconfirm>
                      </div>
                    </div>
                    <div className="ref-kb-vector-detail">提供商：{model.provider || '-'} · 维度：{model.dimensions}</div>
                    <div className="ref-kb-vector-detail">地址：{model.baseUrl}</div>
                    {model.lastTestAt ? (
                      <div className="ref-kb-vector-detail">
                        上次测试：{new Date(model.lastTestAt).toLocaleString()} ·{' '}
                        {model.lastTestStatus === 'success' ? '通过' : '失败'}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Spin>
      </SettingsOverlayDrawer>

      <VectorModelFormDialog
        open={formOpen}
        model={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          void load();
        }}
      />
    </>
  );
}
