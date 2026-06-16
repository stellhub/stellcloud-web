import { renderDataTable, renderMetricGrid } from './html';
import type { ModulePage, ModulePageDefinition } from './types';

export function createStandardModulePage(definition: ModulePageDefinition): ModulePage {
  return {
    definition,
    render() {
      return `
        <section class="panel submodule-summary">
          <div>
            <p class="section-kicker">Submodule</p>
            <h2>${definition.title}</h2>
            <p>${definition.subtitle}</p>
          </div>
        </section>

        ${renderMetricGrid(definition.metrics)}

        <section class="panel">
          <div class="section-heading">
            <div>
              <p class="section-kicker">Workload View</p>
              <h2>${definition.tableTitle}</h2>
            </div>
          </div>
          ${renderDataTable(definition.table)}
        </section>
      `;
    },
  };
}

export function renderModuleActions(definition: Pick<ModulePageDefinition, 'actions'>, title: string): string {
  return `
    <p class="section-kicker">Module Actions</p>
    <h2>${title}</h2>
    <div class="operation-list">
      ${definition.actions
        .map(
          (operation, index) => `
            <button class="operation-button" data-action="simulate" data-operation="${operation}">
              <span>${String(index + 1).padStart(2, '0')}</span>${operation}
            </button>
          `,
        )
        .join('')}
    </div>
  `;
}
