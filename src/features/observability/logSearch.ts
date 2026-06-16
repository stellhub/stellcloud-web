import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '日志检索',
  subtitle: '默认首页展示跨服务日志查询，支持时间范围、服务名、级别、Trace ID 和全文条件。',
  metrics: [
    { label: '每分钟日志', value: '86K', tone: 'blue' },
    { label: '查询耗时', value: '128ms', tone: 'green' },
    { label: '异常日志', value: '1.8K', tone: 'orange' },
    { label: '索引告警', value: '1', tone: 'red' },
  ],
  tableTitle: '最近日志',
  table: {
    columns: ['时间', '服务', '级别', 'Trace', '摘要'],
    rows: [
      ['11:42:08', 'payment-service', 'ERROR', '9f13c2', 'Timeout waiting for downstream'],
      ['11:41:55', 'stellgate-edge', 'WARN', 'a12de8', 'Route policy fallback applied'],
      ['11:40:39', 'stellflow-broker', 'ERROR', 'bb4217', 'Partition leader unavailable'],
      ['11:39:21', 'inventory-service', 'INFO', '77d8a0', 'Stock snapshot refreshed'],
    ],
  },
  actions: ['执行检索', '保存查询', '导出结果', '跳转 Trace'],
});
