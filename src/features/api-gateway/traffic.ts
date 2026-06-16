import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '流量策略',
  subtitle: '管理限流、重试、超时、降级、缓存和流量镜像规则。',
  metrics: [
    { label: '流量策略', value: '73', tone: 'blue' },
    { label: '限流命中', value: '1.2K', tone: 'orange' },
    { label: '降级次数', value: '38', tone: 'red' },
    { label: '缓存命中', value: '82%', tone: 'green' },
  ],
  tableTitle: '流量控制策略',
  table: {
    columns: ['路由', '限流', '超时', '重试', '状态'],
    rows: [
      ['/api/order/**', '3000 rpm', '2s', '2', 'Enabled'],
      ['/api/pay/**', '1200 rpm', '1s', '0', 'Watch'],
      ['/api/logs/**', '5000 rpm', '3s', '1', 'Enabled'],
      ['/api/config/**', '800 rpm', '2s', '1', 'Enabled'],
    ],
  },
  actions: ['新增策略', '调整阈值', '流量镜像', '压测验证'],
});
