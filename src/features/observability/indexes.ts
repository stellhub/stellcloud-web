import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '索引治理',
  subtitle: '管理日志索引模板、生命周期、容量、冷热分层和保留策略。',
  metrics: [
    { label: '索引数', value: '186', tone: 'blue' },
    { label: '热数据', value: '12.8TB', tone: 'green' },
    { label: '待迁移', value: '9', tone: 'orange' },
    { label: '红色索引', value: '1', tone: 'red' },
  ],
  tableTitle: '索引状态',
  table: {
    columns: ['索引', '日期', '文档数', '容量', '状态'],
    rows: [
      ['stellspec-logs-2026.05.28', '2026-05-28', '248M', '380GB', 'Green'],
      ['stellspec-logs-2026.05.27', '2026-05-27', '231M', '356GB', 'Green'],
      ['stellspec-logs-2026.05.26', '2026-05-26', '219M', '342GB', 'Yellow'],
      ['stellspec-logs-2026.05.25', '2026-05-25', '207M', '326GB', 'Red'],
    ],
  },
  actions: ['查看模板', '迁移冷存储', '扩容索引', '设置保留'],
});
