/**
 * 业务 API 客户端：包裹 crud / login 云函数，做类型化与错误归一
 */

import type { Category } from './schema';
import type { EncryptedField } from './crypto';
import { callFn } from './cloud';

export interface DocField {
  key: string;
  label: string;
  sensitive: boolean;
  /** 非敏感字段：明文 */
  value?: string;
  /** 敏感字段：加密对象 */
  enc?: EncryptedField;
}

export interface DocBase {
  _id?: string;
  _openid?: string;
  title: string;
  fields: DocField[];
  plainHints?: string[];
  dueDate?: string;
  remindBefore?: number;
  repeat?: 'none' | 'monthly' | 'yearly';
  createdAt?: string;
  updatedAt?: string;
}

export interface DueDoc extends DocBase {
  _category: Category;
}

export const api = {
  login() {
    return callFn<{ openid: string; hasMaster: boolean; salt: string | null }>('login');
  },
  setMaster(salt: string, verifier: string) {
    return callFn<{ ok: true }>('crud', { action: 'setMaster', salt, verifier });
  },
  verifyMaster(verifier: string) {
    return callFn<{ valid: boolean }>('crud', { action: 'verifyMaster', verifier });
  },
  resetMaster() {
    return callFn<{ removed: Record<string, number> }>('crud', { action: 'resetMaster', confirm: 'RESET' });
  },
  list(category: Category, opts: { limit?: number; skip?: number } = {}) {
    return callFn<{ items: DocBase[] }>('crud', { action: 'list', category, ...opts });
  },
  get(category: Category, id: string) {
    return callFn<{ item: DocBase }>('crud', { action: 'get', category, id });
  },
  create(category: Category, doc: DocBase) {
    return callFn<{ id: string }>('crud', { action: 'create', category, doc });
  },
  update(category: Category, id: string, doc: Partial<DocBase>) {
    return callFn<{ id: string }>('crud', { action: 'update', category, id, doc });
  },
  remove(category: Category, id: string) {
    return callFn<{ id: string }>('crud', { action: 'remove', category, id });
  },
  dueSoon(withinDays = 14) {
    return callFn<{ items: DueDoc[] }>('crud', { action: 'dueSoon', withinDays });
  },
  transcribe(fileID: string) {
    return callFn<{ text: string }>('transcribe', { fileID });
  },
  extract(text: string) {
    return callFn<ExtractResult>('extract', { text });
  },
};

export interface ExtractResult {
  category: Category | null;
  title: string;
  fields: Record<string, string>;
  confidence: number;
}
