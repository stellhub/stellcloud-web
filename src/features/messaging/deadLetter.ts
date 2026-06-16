import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '死信队列',
  subtitle: '管理消费失败后的死信消息、失败原因、重试策略和人工处理流程。',
  metrics: [
    { label: 'DLQ 消息', value: '18', tone: 'red' },
    { label: '可重试', value: '11', tone: 'green' },
    { label: '待确认', value: '5', tone: 'orange' },
    { label: '影响 Topic', value: '4', tone: 'blue' },
  ],
  tableTitle: '死信消息',
  table: {
    columns: ['消息 ID', '来源 Topic', '消费组', '失败原因', '状态'],
    rows: [
      ['msg-8f21', 'orders.events', 'billing-worker', 'schema mismatch', 'Retryable'],
      ['msg-3a92', 'logs.ingress', 'stellspec-loader', 'parse error', 'Manual'],
      ['msg-77c1', 'gateway.audit', 'risk-inspector', 'timeout', 'Retryable'],
      ['msg-421d', 'config.change', 'client-sync', 'invalid version', 'Ignored'],
    ],
  },
  actions: ['批量重试', '下载消息', '标记忽略', '创建规则'],
});
