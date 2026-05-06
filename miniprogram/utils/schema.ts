/**
 * 数据 schema 定义：v1 三类
 * - credentials  证件类（身份证/驾驶证/护照）
 * - accounts     账号密码类
 * - items        重要物品位置
 *
 * 字段标注 sensitive: true 的，必须在客户端 AES-GCM 加密后再写库
 */

export type Category = 'credential' | 'account' | 'item';

export interface FieldDef {
  key: string;
  label: string;
  /** true = 写库前必须加密；false = 明文（用于搜索/列表展示） */
  sensitive: boolean;
  /** input 类型提示 */
  type: 'text' | 'password' | 'number' | 'textarea';
  placeholder?: string;
}

export interface CategorySchema {
  category: Category;
  label: string;
  /** 用于 LLM prompt 的描述 */
  intent: string;
  fields: FieldDef[];
}

/**
 * 公共提醒字段（任何 category 的条目都可挂提醒）
 * - dueDate:   ISO 日期字符串 YYYY-MM-DD
 * - remindBefore: 到期前 N 天开始提醒（默认 7）
 * - repeat:    重复策略
 */
export interface ReminderInfo {
  dueDate?: string;
  remindBefore?: number;
  repeat?: 'none' | 'monthly' | 'yearly';
}

/**
 * 计算到期剩余天数；无 dueDate 返回 null
 */
export function daysUntil(dueDate?: string): number | null {
  if (!dueDate) return null;
  const due = new Date(dueDate + 'T00:00:00').getTime();
  const today = new Date(new Date().toDateString()).getTime();
  return Math.round((due - today) / 86400000);
}

export const SCHEMAS: Record<Category, CategorySchema> = {
  credential: {
    category: 'credential',
    label: '证件',
    intent: '身份证、驾驶证、护照、社保卡等带号码的官方证件',
    fields: [
      { key: 'name', label: '证件名称', sensitive: false, type: 'text', placeholder: '如：身份证' },
      { key: 'holder', label: '持有人', sensitive: false, type: 'text' },
      { key: 'number', label: '证件号', sensitive: true, type: 'text' },
      { key: 'expireAt', label: '有效期', sensitive: false, type: 'text', placeholder: 'YYYY-MM-DD' },
      { key: 'note', label: '备注', sensitive: false, type: 'textarea' },
    ],
  },
  account: {
    category: 'account',
    label: '账号密码',
    intent: '网站、App、邮箱、银行 等需要登录的账户',
    fields: [
      { key: 'service', label: '服务名', sensitive: false, type: 'text', placeholder: '如：网易邮箱' },
      { key: 'username', label: '用户名/账号', sensitive: false, type: 'text' },
      { key: 'password', label: '密码', sensitive: true, type: 'password' },
      { key: 'url', label: '入口', sensitive: false, type: 'text' },
      { key: 'note', label: '备注', sensitive: false, type: 'textarea' },
    ],
  },
  item: {
    category: 'item',
    label: '物品位置',
    intent: '钥匙、首饰、合同、存折、护照实物 等需要记住"放在哪里"的东西',
    fields: [
      { key: 'name', label: '物品名称', sensitive: false, type: 'text', placeholder: '如：户口本' },
      { key: 'location', label: '存放位置', sensitive: false, type: 'text', placeholder: '如：书房抽屉第二层' },
      { key: 'note', label: '备注', sensitive: false, type: 'textarea' },
    ],
  },
};

export function getSchema(c: Category): CategorySchema {
  return SCHEMAS[c];
}
