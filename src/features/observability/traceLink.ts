import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: 'Trace 关联',
  subtitle: '通过 Trace ID 和 Span ID 将日志与链路调用、网关入口和消息消费串联。',
  metrics: [
    { label: 'Trace 命中', value: '94%', tone: 'green' },
    { label: '慢链路', value: '37', tone: 'orange' },
    { label: '跨服务调用', value: '412K', tone: 'blue' },
    { label: '断链日志', value: '83', tone: 'red' },
  ],
  tableTitle: 'Trace 关联结果',
  table: {
    columns: ['Trace', '入口', '服务数', '耗时', '状态'],
    rows: [
      ['9f13c2', '/api/pay/create', '7', '2.8s', 'Slow'],
      ['a12de8', '/api/order/list', '5', '340ms', 'Normal'],
      ['bb4217', 'logs.ingress consumer', '4', '1.6s', 'Watch'],
      ['77d8a0', '/api/inventory/sync', '6', '680ms', 'Normal'],
    ],
  },
  actions: ['查看链路', '定位慢点', '关联日志', '生成报告'],
});
