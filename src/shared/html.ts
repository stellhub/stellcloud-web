import type { DataTable, Metric } from './types';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeAttribute(value: string): string {
  return escapeHtml(value);
}

export function renderMetricGrid(metrics: Metric[]): string {
  return `
    <section class="metric-grid" aria-label="Module metrics">
      ${metrics
        .map(
          (metric) => `
            <article class="metric-card tone-${metric.tone}">
              <span>${metric.label}</span>
              <strong>${metric.value}</strong>
            </article>
          `,
        )
        .join('')}
    </section>
  `;
}

export function renderDataTable(table: DataTable): string {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>${table.columns.map((column) => `<th>${column}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${table.rows
            .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}
