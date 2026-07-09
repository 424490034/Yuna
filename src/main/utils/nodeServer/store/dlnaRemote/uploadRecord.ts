import { StoreStorageKey } from '../../../../consts';
import { DLNARemoteUploadRecord } from '../../types';
import { ListModel } from '../listModel';

class DLNARemoteUploadRecordStoreClass extends ListModel {
  modelKey = StoreStorageKey.DLNARemoteUploadRecordStore;

  public query(): DLNARemoteUploadRecord[] {
    const records = this.getStore<DLNARemoteUploadRecord[] | undefined>(this.modelKey);

    if (!Array.isArray(records)) {
      return [];
    }

    return [...records].sort((left, right) => right.uploadedAt - left.uploadedAt);
  }

  public add(record: DLNARemoteUploadRecord): DLNARemoteUploadRecord {
    const records = this.query();
    this.setStore<DLNARemoteUploadRecord[]>(this.modelKey, [record, ...records]);
    return record;
  }

  public detail(recordId: string): DLNARemoteUploadRecord | undefined {
    return this.query().find((record) => record.id === recordId);
  }

  public update(recordId: string, data: Partial<DLNARemoteUploadRecord>): DLNARemoteUploadRecord {
    const records = this.query();
    const targetRecord = records.find((record) => record.id === recordId);

    if (!targetRecord) {
      throw new Error('UPLOAD_RECORD_NOT_FOUND');
    }

    const nextRecord = {
      ...targetRecord,
      ...data,
    };

    this.setStore<DLNARemoteUploadRecord[]>(
      this.modelKey,
      records.map((record) => (record.id === recordId ? nextRecord : record)),
    );

    return nextRecord;
  }

  public delete(recordId: string): DLNARemoteUploadRecord {
    const records = this.query();
    const targetRecord = records.find((record) => record.id === recordId);

    if (!targetRecord) {
      throw new Error('UPLOAD_RECORD_NOT_FOUND');
    }

    this.setStore<DLNARemoteUploadRecord[]>(
      this.modelKey,
      records.filter((record) => record.id !== recordId),
    );

    return targetRecord;
  }

  public findByStoredName(storedName: string): DLNARemoteUploadRecord | undefined {
    return this.query().find((record) => record.storedName === storedName);
  }
}

export const DLNARemoteUploadRecordStore = new DLNARemoteUploadRecordStoreClass();
