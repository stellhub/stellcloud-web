import { findBackend } from '../../app/backendDirectory';
import { normalizeError, requestBackend } from '../../app/httpClient';
import { escapeAttribute, escapeHtml } from '../../shared/html';
import type { HttpMethod, MetricTone, ModulePage, ModulePageDefinition } from '../../shared/types';

type ConfigFormat = 'txt' | 'yaml' | 'properties' | 'toml' | 'json';
type ConfigEnvironment = 'dev' | 'uat' | 'pre' | 'prod';
type ConfigStatus = 'draft' | 'published';
type ConfigMode = 'files' | 'feature-flags';
type FeatureFlagType = 'BOOLEAN' | 'STRING' | 'NUMBER' | 'JSON';

interface AppConfigRecord {
  id: string;
  appId?: string;
  name: string;
  description: string;
  environment: string;
  cluster: string;
  group: string;
  format: ConfigFormat;
  formatLocked: boolean;
  content: string;
  version: string;
  status: ConfigStatus;
  updatedBy: string;
  updatedAt: string;
  publishedAt?: string;
}

interface ValidationIssue {
  line: number;
  message: string;
}

interface ValidationResult {
  ok: boolean;
  message: string;
  issues: ValidationIssue[];
}

interface FormatResult {
  ok: boolean;
  content: string;
  issues: ValidationIssue[];
}

interface AppConfigListResponse {
  records: AppConfigRecord[];
}

interface AppConfigScopeResponse {
  environments: string[];
  clustersByEnvironment: Record<string, string[]>;
  groups: string[];
}

interface FeatureFlagRecord {
  id: string;
  appId?: string;
  key: string;
  name: string;
  description: string;
  environment: string;
  cluster: string;
  group: string;
  type: FeatureFlagType;
  enabled: boolean;
  defaultValue: unknown;
  rules: unknown;
  variants: unknown;
  rollout: unknown;
  content: string;
  version: string;
  status: ConfigStatus;
  updatedBy: string;
  updatedAt: string;
  publishedAt?: string;
  validationIssues?: ValidationIssue[];
}

interface FeatureFlagListResponse {
  records: FeatureFlagRecord[];
}

interface JsonParseResult {
  ok: boolean;
  value: unknown;
  issues: ValidationIssue[];
}

type RemoteState = 'idle' | 'loading' | 'ready' | 'error';

const storageKey = 'stellcloud.app-config.records.v1';
const featureFlagStorageKey = 'stellcloud.app-config.feature-flags.v1';
const appIdStorageKey = 'stellcloud.current-app-id.v1';
const environmentStorageKey = 'stellcloud.app-config.environment.v1';
const clusterStorageKey = 'stellcloud.app-config.cluster.v1';
const groupStorageKey = 'stellcloud.app-config.group.v1';
const groupOptionsStorageKey = 'stellcloud.app-config.group-options.v1';
const modeStorageKey = 'stellcloud.app-config.mode.v1';
const userNameStorageKey = 'stellcloud.current-user-name.v1';
const defaultAppId = 'stellhub.core.middleware.stellcloud.admin';
const defaultUserName = 'xiaoy';

const environmentOptions: ConfigEnvironment[] = ['dev', 'uat', 'pre', 'prod'];

const formatOptions: Array<{ value: ConfigFormat; label: string }> = [
  { value: 'txt', label: 'TXT' },
  { value: 'yaml', label: 'YAML' },
  { value: 'properties', label: 'Properties' },
  { value: 'toml', label: 'TOML' },
  { value: 'json', label: 'JSON' },
];

const featureFlagTypeOptions: Array<{ value: FeatureFlagType; label: string }> = [
  { value: 'BOOLEAN', label: 'Boolean' },
  { value: 'STRING', label: 'String' },
  { value: 'NUMBER', label: 'Number' },
  { value: 'JSON', label: 'JSON' },
];

const definition: ModulePageDefinition = {
  title: '应用配置',
  subtitle: '面向应用维度管理配置内容，提供查看、编辑、删除、发布和前端格式化校验能力。',
  metrics: [],
  tableTitle: '应用配置列表',
  table: { columns: [], rows: [] },
  actions: ['查看配置', '保存草稿', '发布配置', '删除配置'],
};

let records = loadRecords();
let featureFlags = loadFeatureFlags();
let customGroups = loadCustomGroups();
let scopeOptions = createScopeOptions(records, featureFlags);
let selectedEnvironment = loadEnvironmentValue(environmentStorageKey, records[0]?.environment ?? 'prod');
let selectedCluster = loadScopeValue(clusterStorageKey, findClustersForEnvironment(selectedEnvironment, 'default')[0] ?? 'default');
let selectedGroup = loadScopeValue(groupStorageKey, findGroups('default')[0] ?? 'default');
let selectedRecordId = readSelectedIdFromLocation() ?? findScopedRecords()[0]?.id ?? records[0]?.id ?? '';
let selectedFeatureFlagKey = readSelectedFeatureFlagFromLocation() ?? findScopedFeatureFlags()[0]?.key ?? featureFlags[0]?.key ?? '';
let activeMode: ConfigMode = loadConfigMode();
let validationResult: ValidationResult = createValidationResult(true, '当前配置格式有效。');
let featureFlagValidationResult: ValidationResult = createValidationResult(true, '当前 Feature Flag 策略有效。');
let remoteState: RemoteState = 'idle';
let remoteError = '';

const appConfigPage: ModulePage = {
  definition,
  renderContext() {
    return `
      <section class="config-context-layout" data-config-context>
        ${renderScopePanel()}
      </section>
    `;
  },
  render() {
    return `
      <section class="app-config-workbench" data-app-config-workbench></section>
    `;
  },
  mount(container) {
    renderWorkbench(container);
    renderConfigContext(container);
    void refreshRemoteRecords(container);
  },
};

export default appConfigPage;

function renderWorkbench(container: HTMLElement): void {
  const workbench = container.querySelector<HTMLElement>('[data-app-config-workbench]');

  if (!workbench) {
    return;
  }

  syncStateFromLocation();
  const selectedRecord = getSelectedRecord();
  validationResult = validateRecord(selectedRecord);
  workbench.innerHTML = renderWorkbenchView(selectedRecord, validationResult);
  bindWorkbenchEvents(container);
}

function renderConfigContext(container: HTMLElement): void {
  const context = container.querySelector<HTMLElement>('[data-config-context]');

  if (!context) {
    return;
  }

  context.innerHTML = renderScopePanel();
  bindScopeEvents(container);
}

function bindScopeEvents(container: HTMLElement): void {
  container.querySelector<HTMLSelectElement>('[data-scope-field="environment"]')?.addEventListener('change', (event) => {
    selectedEnvironment = normalizeEnvironment((event.currentTarget as HTMLSelectElement).value);
    selectedCluster = findClustersForEnvironment(selectedEnvironment, 'default')[0] ?? 'default';
    handleScopeChanged(container);
  });

  container.querySelector<HTMLSelectElement>('[data-scope-field="cluster"]')?.addEventListener('change', (event) => {
    selectedCluster = (event.currentTarget as HTMLSelectElement).value;
    handleScopeChanged(container);
  });

  container.querySelector<HTMLSelectElement>('[data-scope-field="group"]')?.addEventListener('change', (event) => {
    selectedGroup = normalizeGroupName((event.currentTarget as HTMLSelectElement).value);
    handleScopeChanged(container);
  });

  container.querySelector<HTMLButtonElement>('[data-group-action="create"]')?.addEventListener('click', () => {
    createConfigGroup(container);
  });

  container.querySelector<HTMLButtonElement>('[data-group-action="rename"]')?.addEventListener('click', () => {
    void renameConfigGroup(container);
  });

  container.querySelector<HTMLButtonElement>('[data-group-action="delete"]')?.addEventListener('click', () => {
    deleteConfigGroup(container);
  });
}

function handleScopeChanged(container: HTMLElement): void {
  selectedGroup = normalizeGroupName(selectedGroup);
  ensureCustomGroup(selectedGroup);
  saveScope();
  selectedRecordId = findScopedRecords()[0]?.id ?? '';
  selectedFeatureFlagKey = findScopedFeatureFlags()[0]?.key ?? '';
  syncSelectedRecordInLocation(selectedRecordId);
  syncSelectedFeatureFlagInLocation(selectedFeatureFlagKey);
  renderConfigContext(container);
  renderWorkbench(container);
  void refreshRemoteRecords(container);
}

function createConfigGroup(container: HTMLElement): void {
  const value = window.prompt('请输入新的配置组名称，例如 payments 或 feature-flags.checkout：', '');

  if (!value?.trim()) {
    return;
  }

  const group = normalizeGroupName(value);
  ensureCustomGroup(group);
  selectedGroup = group;
  handleScopeChanged(container);
}

async function renameConfigGroup(container: HTMLElement): Promise<void> {
  const oldGroup = selectedGroup;
  const value = window.prompt('请输入新的配置组名称：', oldGroup);

  if (!value?.trim()) {
    return;
  }

  const nextGroup = normalizeGroupName(value);

  if (nextGroup === oldGroup) {
    return;
  }

  const scopedRecords = findScopedRecords();
  const scopedFlags = findScopedFeatureFlags();

  try {
    await Promise.all([
      ...scopedRecords.filter((record) => !isLocalRecord(record)).map((record) =>
        requestConfigApi<AppConfigRecord>(
          `/configs/${encodeURIComponent(record.id)}`,
          'PUT',
          toRemotePayload({ ...record, group: nextGroup }),
        ),
      ),
      ...scopedFlags.filter((flag) => !isLocalFeatureFlag(flag)).map((flag) =>
        requestConfigApi<FeatureFlagRecord>(
          `/feature-flags/${encodeURIComponent(flag.key)}`,
          'PUT',
          toFeatureFlagPayload({ ...flag, group: nextGroup }),
        ),
      ),
    ]);
    records = records.map((record) => (isRecordInGroup(record, oldGroup) ? { ...record, group: nextGroup } : record));
    featureFlags = featureFlags.map((flag) => (isFeatureFlagInGroup(flag, oldGroup) ? { ...flag, group: nextGroup } : flag));
    removeCustomGroup(oldGroup);
    ensureCustomGroup(nextGroup);
    selectedGroup = nextGroup;
    remoteState = 'ready';
    remoteError = '';
    saveRecords();
    saveFeatureFlags();
  } catch (error) {
    remoteState = 'error';
    remoteError = `重命名配置组失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
  }

  handleScopeChanged(container);
}

function deleteConfigGroup(container: HTMLElement): void {
  const hasRecords = findScopedRecords().length > 0;
  const hasFlags = findScopedFeatureFlags().length > 0;

  if (hasRecords || hasFlags) {
    window.alert('当前配置组仍包含配置文件或 Feature Flag，请先迁移或删除组内资源。');
    return;
  }

  removeCustomGroup(selectedGroup);
  selectedGroup = findGroups('default').filter((group) => group !== selectedGroup)[0] ?? 'default';
  saveScope();
  renderConfigContext(container);
  renderWorkbench(container);
}

function bindWorkbenchEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('[data-config-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      activeMode = button.dataset.configMode === 'feature-flags' ? 'feature-flags' : 'files';
      saveConfigMode();
      renderWorkbench(container);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-config-select]').forEach((item) => {
    item.addEventListener('click', () => {
      selectedRecordId = item.dataset.configSelect ?? selectedRecordId;
      syncSelectedRecordInLocation(selectedRecordId);
      renderWorkbench(container);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-config-action="create"]')?.addEventListener('click', () => {
    const record = createBlankRecord(undefined, selectedEnvironment, selectedCluster, selectedGroup);
    records = [record, ...records];
    selectedRecordId = record.id;
    saveRecords();
    syncSelectedRecordInLocation(record.id);
    renderConfigContext(container);
    renderWorkbench(container);
  });

  container.querySelector<HTMLButtonElement>('[data-config-action="validate"]')?.addEventListener('click', () => {
    const draft = readRecordFromForm(container);
    validationResult = validateRecord(draft);
    renderValidation(container, validationResult);
  });

  container.querySelector<HTMLButtonElement>('[data-config-action="format"]')?.addEventListener('click', () => {
    const draft = readRecordFromForm(container);
    const result = formatContent(draft.format, draft.content);

    if (result.ok) {
      const editor = container.querySelector<HTMLTextAreaElement>('[data-config-field="content"]');

      if (editor) {
        editor.value = result.content;
      }

      validationResult = validateRecord({ ...draft, content: result.content });
    } else {
      validationResult = createValidationResult(false, '格式化失败，请先修正配置内容。', result.issues);
    }

    renderValidation(container, validationResult);
  });

  container.querySelector<HTMLButtonElement>('[data-config-action="save"]')?.addEventListener('click', () => {
    void saveDraft(container);
  });

  container.querySelector<HTMLButtonElement>('[data-config-action="publish"]')?.addEventListener('click', () => {
    void publishDraft(container);
  });

  container.querySelector<HTMLButtonElement>('[data-config-action="delete"]')?.addEventListener('click', () => {
    void deleteDraft(container);
  });

  container.querySelector<HTMLSelectElement>('[data-config-field="format"]')?.addEventListener('change', () => {
    const draft = readRecordFromForm(container);
    validationResult = validateRecord(draft);
    renderValidation(container, validationResult);
  });

  bindFeatureFlagEvents(container);
}

async function refreshRemoteRecords(container: HTMLElement): Promise<void> {
  remoteState = 'loading';
  remoteError = '';
  renderWorkbench(container);

  try {
    const [scopeResponse, configResponse, featureFlagResponse] = await Promise.all([
      requestConfigApi<AppConfigScopeResponse>(`/configs/scope?appId=${encodeURIComponent(getCurrentAppId())}`),
      requestConfigApi<AppConfigListResponse>(`/configs?${buildAppScopeQuery().toString()}`),
      requestConfigApi<FeatureFlagListResponse>(`/feature-flags?${buildAppScopeQuery().toString()}`),
    ]);

    applyScopeResponse(scopeResponse);
    records = mergeScopedRecords(records, configResponse.records.map(normalizeRecord));
    featureFlags = mergeScopedFeatureFlags(featureFlags, featureFlagResponse.records.map(normalizeFeatureFlag));
    selectedRecordId = readSelectedIdFromLocation() ?? findScopedRecords()[0]?.id ?? records[0]?.id ?? '';
    selectedFeatureFlagKey =
      readSelectedFeatureFlagFromLocation() ?? findScopedFeatureFlags()[0]?.key ?? featureFlags[0]?.key ?? '';
    remoteState = 'ready';
    saveRecords();
    saveFeatureFlags();
  } catch (error) {
    remoteState = 'error';
    remoteError = `加载 stellcloud-control-plane 失败，当前展示本地缓存：${normalizeError(error)}`;
  }

  renderConfigContext(container);
  renderWorkbench(container);
}

async function saveDraft(container: HTMLElement): Promise<void> {
  const draft = readRecordFromForm(container);
  const result = validateRecord(draft);

  if (!result.ok) {
    validationResult = result;
    renderValidation(container, result);
    return;
  }

  try {
    const method: HttpMethod = isLocalRecord(draft) ? 'POST' : 'PUT';
    const path = method === 'POST' ? '/configs' : `/configs/${encodeURIComponent(draft.id)}`;
    const saved = await requestConfigApi<AppConfigRecord>(
      path,
      method,
      toRemotePayload({ ...draft, status: 'draft' }),
    );
    upsertRecord(normalizeRecord(saved));
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `保存失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderConfigContext(container);
    renderWorkbench(container);
    return;
  }

  renderConfigContext(container);
  renderWorkbench(container);
}

async function publishDraft(container: HTMLElement): Promise<void> {
  const draft = readRecordFromForm(container);
  const result = validateRecord(draft);

  if (!result.ok) {
    validationResult = result;
    renderValidation(container, result);
    return;
  }

  const confirmed = await confirmPublish(draft);

  if (!confirmed) {
    return;
  }

  try {
    const published = await requestConfigApi<AppConfigRecord>(
      `/configs/${encodeURIComponent(draft.id)}/publish`,
      'POST',
      toRemotePayload(draft),
    );
    upsertRecord(normalizeRecord(published));
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `发布失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderConfigContext(container);
    renderWorkbench(container);
    return;
  }

  renderConfigContext(container);
  renderWorkbench(container);
}

function confirmPublish(record: AppConfigRecord): Promise<boolean> {
  document.querySelector('[data-publish-confirm-modal]')?.remove();

  return new Promise((resolve) => {
    const modal = document.createElement('div');
    const close = (confirmed: boolean): void => {
      document.removeEventListener('keydown', handleKeydown);
      modal.remove();
      resolve(confirmed);
    };
    const handleKeydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        close(false);
      }
    };

    modal.className = 'publish-confirm-backdrop';
    modal.dataset.publishConfirmModal = 'true';
    modal.innerHTML = `
      <section class="publish-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="publish-confirm-title">
        <div class="publish-confirm-header">
          <span class="publish-confirm-mark" aria-hidden="true"></span>
          <div>
            <p class="section-kicker">Release Confirmation</p>
            <h2 id="publish-confirm-title">发布配置</h2>
          </div>
        </div>

        <p class="publish-confirm-message">
          即将把当前配置发布到
          <strong>${escapeHtml(record.environment)} / ${escapeHtml(record.cluster)} / ${escapeHtml(record.group)}</strong>
          ，发布后文件格式将被锁定。
        </p>

        <dl class="publish-confirm-detail">
          <div>
            <dt>配置名称</dt>
            <dd>${escapeHtml(record.name || record.id)}</dd>
          </div>
          <div>
            <dt>格式</dt>
            <dd>${renderFormatLabel(record.format)}</dd>
          </div>
          <div>
            <dt>版本</dt>
            <dd>${escapeHtml(record.version)}</dd>
          </div>
        </dl>

        <div class="publish-confirm-actions">
          <button class="secondary-action" type="button" data-publish-confirm-action="cancel">取消</button>
          <button class="secondary-action publish-action publish-confirm-primary" type="button" data-publish-confirm-action="confirm">
            确认发布
          </button>
        </div>
      </section>
    `;

    document.body.appendChild(modal);
    document.addEventListener('keydown', handleKeydown);

    modal.addEventListener('click', (event) => {
      if (event.target === modal) {
        close(false);
      }
    });

    modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="cancel"]')?.addEventListener('click', () => {
      close(false);
    });
    modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="confirm"]')?.addEventListener('click', () => {
      close(true);
    });
    modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="confirm"]')?.focus();
  });
}

async function deleteDraft(container: HTMLElement): Promise<void> {
  const draft = readRecordFromForm(container);
  const confirmed = window.confirm(`确认删除配置 ${draft.name || draft.id}？`);

  if (!confirmed) {
    return;
  }

  try {
    const params = new URLSearchParams({
      appId: getCurrentAppId(),
      environment: selectedEnvironment,
      cluster: selectedCluster,
    });
    await requestConfigApi<void>(`/configs/${encodeURIComponent(draft.id)}?${params.toString()}`, 'DELETE');
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `删除失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderConfigContext(container);
    renderWorkbench(container);
    return;
  }

  records = records.filter((record) => record.id !== draft.id);

  if (records.length === 0) {
    records = [createBlankRecord(undefined, selectedEnvironment, selectedCluster)];
  }

  selectedRecordId = findScopedRecords()[0]?.id ?? records[0].id;
  saveRecords();
  syncSelectedRecordInLocation(selectedRecordId);
  renderConfigContext(container);
  renderWorkbench(container);
}

function bindFeatureFlagEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('[data-feature-select]').forEach((item) => {
    item.addEventListener('click', () => {
      selectedFeatureFlagKey = item.dataset.featureSelect ?? selectedFeatureFlagKey;
      syncSelectedFeatureFlagInLocation(selectedFeatureFlagKey);
      renderWorkbench(container);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-feature-action="create"]')?.addEventListener('click', () => {
    const flag = createBlankFeatureFlag(undefined, selectedEnvironment, selectedCluster, selectedGroup);
    featureFlags = [flag, ...featureFlags];
    selectedFeatureFlagKey = flag.key;
    saveFeatureFlags();
    syncSelectedFeatureFlagInLocation(flag.key);
    renderConfigContext(container);
    renderWorkbench(container);
  });

  container.querySelector<HTMLButtonElement>('[data-feature-action="validate"]')?.addEventListener('click', () => {
    const draft = readFeatureFlagFromForm(container);
    featureFlagValidationResult = validateFeatureFlag(draft);
    renderFeatureFlagValidation(container, featureFlagValidationResult);
  });

  container.querySelector<HTMLButtonElement>('[data-feature-action="format"]')?.addEventListener('click', () => {
    const draft = readFeatureFlagFromForm(container);
    const result = validateFeatureFlag(draft);

    if (!result.ok) {
      featureFlagValidationResult = result;
      renderFeatureFlagValidation(container, result);
      return;
    }

    writeFeatureJsonField(container, 'defaultValue', draft.defaultValue);
    writeFeatureJsonField(container, 'rules', draft.rules);
    writeFeatureJsonField(container, 'variants', draft.variants);
    writeFeatureJsonField(container, 'rollout', draft.rollout);
    featureFlagValidationResult = createValidationResult(true, 'Feature Flag JSON 已格式化。');
    renderFeatureFlagValidation(container, featureFlagValidationResult);
  });

  container.querySelector<HTMLButtonElement>('[data-feature-action="save"]')?.addEventListener('click', () => {
    void saveFeatureFlagDraft(container);
  });

  container.querySelector<HTMLButtonElement>('[data-feature-action="publish"]')?.addEventListener('click', () => {
    void publishFeatureFlagDraft(container);
  });

  container.querySelector<HTMLButtonElement>('[data-feature-action="delete"]')?.addEventListener('click', () => {
    void deleteFeatureFlagDraft(container);
  });
}

async function saveFeatureFlagDraft(container: HTMLElement): Promise<void> {
  const draft = readFeatureFlagFromForm(container);
  const result = validateFeatureFlag(draft);

  if (!result.ok) {
    featureFlagValidationResult = result;
    renderFeatureFlagValidation(container, result);
    return;
  }

  try {
    const method: HttpMethod = isLocalFeatureFlag(draft) ? 'POST' : 'PUT';
    const path = method === 'POST' ? '/feature-flags' : `/feature-flags/${encodeURIComponent(draft.key)}`;
    const saved = await requestConfigApi<FeatureFlagRecord>(path, method, toFeatureFlagPayload(draft));
    upsertFeatureFlag(normalizeFeatureFlag(saved));
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `保存 Feature Flag 失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderConfigContext(container);
    renderWorkbench(container);
    return;
  }

  renderConfigContext(container);
  renderWorkbench(container);
}

async function publishFeatureFlagDraft(container: HTMLElement): Promise<void> {
  const draft = readFeatureFlagFromForm(container);
  const result = validateFeatureFlag(draft);

  if (!result.ok) {
    featureFlagValidationResult = result;
    renderFeatureFlagValidation(container, result);
    return;
  }

  const confirmed = await confirmFeatureFlagPublish(draft);

  if (!confirmed) {
    return;
  }

  try {
    const published = await requestConfigApi<FeatureFlagRecord>(
      `/feature-flags/${encodeURIComponent(draft.key)}/publish`,
      'POST',
      toFeatureFlagPayload(draft),
    );
    upsertFeatureFlag(normalizeFeatureFlag(published));
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `发布 Feature Flag 失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderConfigContext(container);
    renderWorkbench(container);
    return;
  }

  renderConfigContext(container);
  renderWorkbench(container);
}

function confirmFeatureFlagPublish(flag: FeatureFlagRecord): Promise<boolean> {
  document.querySelector('[data-publish-confirm-modal]')?.remove();

  return new Promise((resolve) => {
    const modal = document.createElement('div');
    const close = (confirmed: boolean): void => {
      document.removeEventListener('keydown', handleKeydown);
      modal.remove();
      resolve(confirmed);
    };
    const handleKeydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        close(false);
      }
    };

    modal.className = 'publish-confirm-backdrop';
    modal.dataset.publishConfirmModal = 'true';
    modal.innerHTML = `
      <section class="publish-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="feature-publish-confirm-title">
        <div class="publish-confirm-header">
          <span class="publish-confirm-mark" aria-hidden="true"></span>
          <div>
            <p class="section-kicker">Release Confirmation</p>
            <h2 id="feature-publish-confirm-title">发布 Feature Flag</h2>
          </div>
        </div>

        <p class="publish-confirm-message">
          即将发布
          <strong>${escapeHtml(flag.key)}</strong>
          到 <strong>${escapeHtml(flag.environment)} / ${escapeHtml(flag.cluster)} / ${escapeHtml(flag.group)}</strong>。
        </p>

        <dl class="publish-confirm-detail">
          <div>
            <dt>类型</dt>
            <dd>${escapeHtml(flag.type)}</dd>
          </div>
          <div>
            <dt>状态</dt>
            <dd>${flag.enabled ? 'Enabled' : 'Disabled'}</dd>
          </div>
          <div>
            <dt>版本</dt>
            <dd>${escapeHtml(flag.version)}</dd>
          </div>
        </dl>

        <div class="publish-confirm-actions">
          <button class="secondary-action" type="button" data-publish-confirm-action="cancel">取消</button>
          <button class="secondary-action publish-action publish-confirm-primary" type="button" data-publish-confirm-action="confirm">
            确认发布
          </button>
        </div>
      </section>
    `;

    document.body.appendChild(modal);
    document.addEventListener('keydown', handleKeydown);
    modal.addEventListener('click', (event) => {
      if (event.target === modal) {
        close(false);
      }
    });
    modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="cancel"]')?.addEventListener('click', () => {
      close(false);
    });
    modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="confirm"]')?.addEventListener('click', () => {
      close(true);
    });
    modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="confirm"]')?.focus();
  });
}

async function deleteFeatureFlagDraft(container: HTMLElement): Promise<void> {
  const draft = readFeatureFlagFromForm(container);
  const confirmed = window.confirm(`确认删除 Feature Flag ${draft.key}？`);

  if (!confirmed) {
    return;
  }

  try {
    const params = new URLSearchParams({
      appId: getCurrentAppId(),
      environment: selectedEnvironment,
      cluster: selectedCluster,
    });
    await requestConfigApi<void>(`/feature-flags/${encodeURIComponent(draft.key)}?${params.toString()}`, 'DELETE');
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `删除 Feature Flag 失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderConfigContext(container);
    renderWorkbench(container);
    return;
  }

  featureFlags = featureFlags.filter((flag) => flag.key !== draft.key);
  selectedFeatureFlagKey = findScopedFeatureFlags()[0]?.key ?? '';
  saveFeatureFlags();
  syncSelectedFeatureFlagInLocation(selectedFeatureFlagKey);
  renderConfigContext(container);
  renderWorkbench(container);
}

function renderWorkbenchView(selectedRecord: AppConfigRecord, result: ValidationResult): string {
  const selectedFeatureFlag = getSelectedFeatureFlag();

  return `
    ${renderRemoteState()}
    ${renderModeTabs()}
    ${activeMode === 'files' ? renderConfigFilesWorkspace(selectedRecord, result) : renderFeatureFlagWorkspace(selectedFeatureFlag)}
  `;
}

function renderModeTabs(): string {
  return `
    <section class="config-mode-tabs" aria-label="Config workbench mode">
      <button class="${activeMode === 'files' ? 'is-active' : ''}" type="button" data-config-mode="files">
        配置文件
      </button>
      <button class="${activeMode === 'feature-flags' ? 'is-active' : ''}" type="button" data-config-mode="feature-flags">
        Feature Flag
      </button>
    </section>
  `;
}

function renderConfigFilesWorkspace(selectedRecord: AppConfigRecord, result: ValidationResult): string {
  return `
    ${renderConfigMetrics()}
    <section class="config-workspace config-files-workspace">
      <aside class="panel config-list-panel">
        <div class="section-heading">
          <div>
            <p class="section-kicker">Config Files</p>
            <h2>配置查看入口</h2>
          </div>
          <button class="secondary-action compact-action" data-config-action="create">新建配置</button>
        </div>
        <div class="config-list">
          ${
            findScopedRecords().length > 0
              ? findScopedRecords().map((record) => renderConfigListItem(record, record.id === selectedRecord.id)).join('')
              : '<div class="empty-state">当前范围暂无配置文件。</div>'
          }
        </div>
      </aside>

      <section class="panel config-editor-panel">
        <div class="section-heading">
          <div>
            <p class="section-kicker">Frontend Validation</p>
            <h2>配置查看与编辑</h2>
          </div>
          <span class="config-status ${selectedRecord.status}">${renderStatusLabel(selectedRecord.status)}</span>
        </div>

        <form class="config-form" data-config-form>
          <input type="hidden" data-config-field="id" value="${escapeAttribute(selectedRecord.id)}" />
          <input type="hidden" data-config-field="version" value="${escapeAttribute(selectedRecord.version)}" />
          <input type="hidden" data-config-field="status" value="${escapeAttribute(selectedRecord.status)}" />

          <div class="config-field-grid">
            <label class="config-field">
              <span>配置名称</span>
              <input data-config-field="name" value="${escapeAttribute(selectedRecord.name)}" placeholder="application.yaml" />
            </label>
            <label class="config-field">
              <span>格式</span>
              <select data-config-field="format" ${selectedRecord.formatLocked ? 'disabled' : ''}>
                ${formatOptions
                  .map(
                    (format) => `
                      <option value="${format.value}" ${selectedRecord.format === format.value ? 'selected' : ''}>
                        ${format.label}
                      </option>
                    `,
                  )
                  .join('')}
              </select>
              ${selectedRecord.formatLocked ? '<em>已发布配置的文件格式不可修改</em>' : ''}
            </label>
          </div>

          <label class="config-field">
            <span>配置描述</span>
            <input data-config-field="description" value="${escapeAttribute(selectedRecord.description)}" placeholder="描述配置用途和影响范围" />
          </label>

          <label class="config-field config-editor-field">
            <span>配置内容</span>
            <textarea data-config-field="content" spellcheck="false">${escapeHtml(selectedRecord.content)}</textarea>
          </label>
        </form>

        <div class="editor-actions">
          <button class="secondary-action" data-config-action="validate">校验</button>
          <button class="secondary-action" data-config-action="format">格式化</button>
          <button class="secondary-action" data-config-action="save">保存草稿</button>
          <button class="secondary-action publish-action" data-config-action="publish">发布</button>
          <button class="secondary-action danger-action" data-config-action="delete">删除</button>
        </div>

        <div class="config-meta">
          <span>版本 ${escapeHtml(selectedRecord.version)}</span>
          <span>更新人 ${escapeHtml(selectedRecord.updatedBy)}</span>
          <span>更新时间 ${escapeHtml(selectedRecord.updatedAt)}</span>
          ${selectedRecord.publishedAt ? `<span>发布时间 ${escapeHtml(selectedRecord.publishedAt)}</span>` : ''}
        </div>

        <div data-validation-result>
          ${renderValidationResult(result)}
        </div>
      </section>
    </section>
  `;
}

function renderFeatureFlagWorkspace(selectedFlag: FeatureFlagRecord): string {
  featureFlagValidationResult = validateFeatureFlag(selectedFlag);

  return `
    ${renderFeatureFlagMetrics()}
    <section class="config-workspace feature-flag-workspace">
      <aside class="panel config-list-panel">
        <div class="section-heading">
          <div>
            <p class="section-kicker">Feature Flags</p>
            <h2>功能开关入口</h2>
          </div>
          <button class="secondary-action compact-action" data-feature-action="create">新建开关</button>
        </div>
        <div class="config-list">
          ${
            findScopedFeatureFlags().length > 0
              ? findScopedFeatureFlags().map((flag) => renderFeatureFlagListItem(flag, flag.key === selectedFlag.key)).join('')
              : '<div class="empty-state">当前范围暂无 Feature Flag。</div>'
          }
        </div>
      </aside>

      <section class="panel config-editor-panel">
        <div class="section-heading">
          <div>
            <p class="section-kicker">Release Strategy</p>
            <h2>Feature Flag 策略</h2>
          </div>
          <span class="config-status ${selectedFlag.status}">${renderStatusLabel(selectedFlag.status)}</span>
        </div>

        <form class="config-form" data-feature-form>
          <input type="hidden" data-feature-field="id" value="${escapeAttribute(selectedFlag.id)}" />
          <input type="hidden" data-feature-field="version" value="${escapeAttribute(selectedFlag.version)}" />
          <input type="hidden" data-feature-field="status" value="${escapeAttribute(selectedFlag.status)}" />

          <div class="config-field-grid">
            <label class="config-field">
              <span>Flag Key</span>
              <input
                data-feature-field="key"
                value="${escapeAttribute(selectedFlag.key)}"
                placeholder="checkout.new-flow"
                ${isFeatureFlagKeyLocked(selectedFlag) ? 'disabled' : ''}
              />
              ${isFeatureFlagKeyLocked(selectedFlag) ? '<em>Flag Key 创建后不可修改</em>' : ''}
            </label>
            <label class="config-field">
              <span>类型</span>
              <select data-feature-field="type">
                ${featureFlagTypeOptions
                  .map(
                    (type) => `
                      <option value="${type.value}" ${selectedFlag.type === type.value ? 'selected' : ''}>
                        ${type.label}
                      </option>
                    `,
                  )
                  .join('')}
              </select>
            </label>
          </div>

          <div class="config-field-grid">
            <label class="config-field">
              <span>启用状态</span>
              <select data-feature-field="enabled">
                <option value="true" ${selectedFlag.enabled ? 'selected' : ''}>Enabled</option>
                <option value="false" ${selectedFlag.enabled ? '' : 'selected'}>Disabled</option>
              </select>
            </label>
            <label class="config-field">
              <span>发布理由</span>
              <input data-feature-field="reason" value="" placeholder="描述本次变更原因" />
            </label>
          </div>

          <label class="config-field">
            <span>描述</span>
            <input data-feature-field="description" value="${escapeAttribute(selectedFlag.description)}" placeholder="说明开关业务语义、影响链路和回滚方式" />
          </label>

          <div class="feature-json-grid">
            <label class="config-field">
              <span>默认值 JSON</span>
              <textarea data-feature-field="defaultValue" spellcheck="false">${escapeHtml(stringifyJsonValue(selectedFlag.defaultValue, false))}</textarea>
            </label>
            <label class="config-field">
              <span>规则 rules JSON</span>
              <textarea data-feature-field="rules" spellcheck="false">${escapeHtml(stringifyJsonValue(selectedFlag.rules, []))}</textarea>
            </label>
            <label class="config-field">
              <span>变体 variants JSON</span>
              <textarea data-feature-field="variants" spellcheck="false">${escapeHtml(stringifyJsonValue(selectedFlag.variants, null))}</textarea>
            </label>
            <label class="config-field">
              <span>灰度 rollout JSON</span>
              <textarea data-feature-field="rollout" spellcheck="false">${escapeHtml(stringifyJsonValue(selectedFlag.rollout, null))}</textarea>
            </label>
          </div>
        </form>

        <div class="editor-actions">
          <button class="secondary-action" data-feature-action="validate">校验</button>
          <button class="secondary-action" data-feature-action="format">格式化 JSON</button>
          <button class="secondary-action" data-feature-action="save">保存草稿</button>
          <button class="secondary-action publish-action" data-feature-action="publish">发布</button>
          <button class="secondary-action danger-action" data-feature-action="delete">删除</button>
        </div>

        <div class="config-meta">
          <span>版本 ${escapeHtml(selectedFlag.version)}</span>
          <span>更新人 ${escapeHtml(selectedFlag.updatedBy)}</span>
          <span>更新时间 ${escapeHtml(selectedFlag.updatedAt)}</span>
          ${selectedFlag.publishedAt ? `<span>发布时间 ${escapeHtml(selectedFlag.publishedAt)}</span>` : ''}
        </div>

        <div data-feature-validation-result>
          ${renderValidationResult(featureFlagValidationResult)}
        </div>
      </section>
    </section>
  `;
}

function renderRemoteState(): string {
  if (remoteState === 'loading') {
    return `
      <section class="config-remote-panel is-loading">
        <span>正在同步 Nula 控制面数据...</span>
      </section>
    `;
  }

  if (remoteState === 'error') {
    return `
      <section class="config-remote-panel is-error">
        <span>${escapeHtml(remoteError)}</span>
      </section>
    `;
  }

  return '';
}

function renderConfigMetrics(): string {
  const scopedRecords = findScopedRecords();
  const metrics: Array<{ label: string; value: string; tone: MetricTone }> = [
    { label: '配置项', value: String(scopedRecords.length), tone: 'blue' },
    { label: '已发布', value: String(scopedRecords.filter((record) => record.status === 'published').length), tone: 'green' },
    { label: '草稿', value: String(scopedRecords.filter((record) => record.status === 'draft').length), tone: 'orange' },
    { label: '当前组', value: selectedGroup, tone: 'red' },
  ];

  return `
    <section class="metric-grid" aria-label="Application config metrics">
      ${metrics
        .map(
          (metric) => `
            <article class="metric-card tone-${metric.tone}">
              <span>${escapeHtml(metric.label)}</span>
              <strong>${escapeHtml(metric.value)}</strong>
            </article>
          `,
        )
        .join('')}
    </section>
  `;
}

function renderFeatureFlagMetrics(): string {
  const scopedFlags = findScopedFeatureFlags();
  const metrics: Array<{ label: string; value: string; tone: MetricTone }> = [
    { label: 'Feature Flag', value: String(scopedFlags.length), tone: 'blue' },
    { label: '已启用', value: String(scopedFlags.filter((flag) => flag.enabled).length), tone: 'green' },
    { label: '已发布', value: String(scopedFlags.filter((flag) => flag.status === 'published').length), tone: 'orange' },
    { label: '当前组', value: selectedGroup, tone: 'red' },
  ];

  return `
    <section class="metric-grid" aria-label="Feature flag metrics">
      ${metrics
        .map(
          (metric) => `
            <article class="metric-card tone-${metric.tone}">
              <span>${escapeHtml(metric.label)}</span>
              <strong>${escapeHtml(metric.value)}</strong>
            </article>
          `,
        )
        .join('')}
    </section>
  `;
}

function renderConfigListItem(record: AppConfigRecord, active: boolean): string {
  return `
    <button class="config-list-item ${active ? 'is-active' : ''}" data-config-select="${escapeAttribute(record.id)}" type="button">
      <div>
        <strong>${escapeHtml(record.name)}</strong>
        <span>${renderFormatLabel(record.format)} · ${escapeHtml(record.version)}</span>
      </div>
      <div class="config-list-footer">
        <span class="config-status ${record.status}">${renderStatusLabel(record.status)}</span>
      </div>
    </button>
  `;
}

function renderFeatureFlagListItem(flag: FeatureFlagRecord, active: boolean): string {
  return `
    <button class="config-list-item feature-flag-list-item ${active ? 'is-active' : ''}" data-feature-select="${escapeAttribute(flag.key)}" type="button">
      <div>
        <strong>${escapeHtml(flag.key)}</strong>
        <span>${escapeHtml(flag.type)} · ${flag.enabled ? 'Enabled' : 'Disabled'} · ${escapeHtml(flag.version)}</span>
      </div>
      <div class="config-list-footer">
        <span class="config-status ${flag.status}">${renderStatusLabel(flag.status)}</span>
        <span class="flag-state ${flag.enabled ? 'enabled' : 'disabled'}">${flag.enabled ? 'ON' : 'OFF'}</span>
      </div>
    </button>
  `;
}

function renderScopePanel(): string {
  const environments = findEnvironments();
  const clusters = findClustersForEnvironment(selectedEnvironment, '');
  const groups = findGroups(selectedGroup);

  return `
    <section class="panel config-scope-panel">
      <div>
        <p class="section-kicker">Scope</p>
        <h2>配置范围</h2>
      </div>
      <label class="config-field scope-field">
        <span>环境</span>
        <select data-scope-field="environment">
          ${environments
            .map(
              (environment) => `
                <option value="${escapeAttribute(environment)}" ${environment === selectedEnvironment ? 'selected' : ''}>
                  ${escapeHtml(environment)}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
      <label class="config-field scope-field">
        <span>集群</span>
        <select data-scope-field="cluster">
          ${clusters
            .map(
              (cluster) => `
                <option value="${escapeAttribute(cluster)}" ${cluster === selectedCluster ? 'selected' : ''}>
                  ${escapeHtml(cluster)}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
      <label class="config-field scope-field">
        <span>配置组</span>
        <select data-scope-field="group">
          ${groups
            .map(
              (group) => `
                <option value="${escapeAttribute(group)}" ${group === selectedGroup ? 'selected' : ''}>
                  ${escapeHtml(group)}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
      <div class="config-group-actions" aria-label="Config group actions">
        <button class="secondary-action compact-action" type="button" data-group-action="create">新建组</button>
        <button class="secondary-action compact-action" type="button" data-group-action="rename">重命名</button>
        <button class="secondary-action compact-action danger-action" type="button" data-group-action="delete">删除空组</button>
      </div>
    </section>
  `;
}

function renderValidation(container: HTMLElement, result: ValidationResult): void {
  const target = container.querySelector<HTMLElement>('[data-validation-result]');

  if (target) {
    target.innerHTML = renderValidationResult(result);
  }
}

function renderFeatureFlagValidation(container: HTMLElement, result: ValidationResult): void {
  const target = container.querySelector<HTMLElement>('[data-feature-validation-result]');

  if (target) {
    target.innerHTML = renderValidationResult(result);
  }
}

function renderValidationResult(result: ValidationResult): string {
  return `
    <section class="validation-panel ${result.ok ? 'is-valid' : 'is-invalid'}">
      <div>
        <p class="section-kicker">Format Check</p>
        <h3>${escapeHtml(result.message)}</h3>
      </div>
      ${
        result.issues.length === 0
          ? '<p>前端校验已完成，当前内容可以保存或发布。</p>'
          : `
            <ul>
              ${result.issues
                .map((issue) => `<li>第 ${issue.line} 行：${escapeHtml(issue.message)}</li>`)
                .join('')}
            </ul>
          `
      }
    </section>
  `;
}

async function requestConfigApi<T>(path: string, method: HttpMethod = 'GET', body?: unknown): Promise<T> {
  const response = await requestBackend(
    findBackend('stellnula'),
    method,
    path,
    body === undefined ? undefined : JSON.stringify(body),
    getCurrentAppId(),
  );
  const text = await response.text();

  if (!response.ok) {
    throw new Error(extractResponseError(text, response.status));
  }

  if (!text.trim()) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}

function toRemotePayload(record: AppConfigRecord): Record<string, string> {
  return {
    id: record.id,
    appId: getCurrentAppId(),
    name: record.name,
    description: record.description,
    environment: record.environment || selectedEnvironment,
    cluster: record.cluster || selectedCluster,
    group: record.group || selectedGroup,
    format: record.format,
    content: record.content,
    updatedBy: getCurrentUserName(),
  };
}

function extractResponseError(text: string, status: number): string {
  if (!text.trim()) {
    return `HTTP ${status}`;
  }

  try {
    const parsed = JSON.parse(text) as { message?: string; error?: string; detail?: string };
    return parsed.message ?? parsed.error ?? parsed.detail ?? `HTTP ${status}`;
  } catch {
    return text.slice(0, 180);
  }
}

function readRecordFromForm(container: HTMLElement): AppConfigRecord {
  const id = readField(container, 'id');
  const current = records.find((record) => record.id === id) ?? createBlankRecord(id);
  const status = readField(container, 'status') === 'published' ? 'published' : 'draft';
  const format = current.formatLocked ? current.format : normalizeFormat(readField(container, 'format'));

  return {
    ...current,
    id,
    name: readField(container, 'name').trim(),
    description: readField(container, 'description').trim(),
    environment: selectedEnvironment,
    cluster: selectedCluster,
    group: selectedGroup,
    format,
    formatLocked: current.formatLocked,
    content: readField(container, 'content'),
    version: readField(container, 'version') || current.version,
    status,
  };
}

function readFeatureFlagFromForm(container: HTMLElement): FeatureFlagRecord {
  const id = readFeatureField(container, 'id');
  const current = featureFlags.find((flag) => flag.id === id || flag.key === selectedFeatureFlagKey) ?? createBlankFeatureFlag(id);
  const nextKey = (readFeatureField(container, 'key') || current.key).trim();
  const defaultValue = parseJsonField(readFeatureField(container, 'defaultValue'), '默认值 JSON');
  const rules = parseJsonField(readFeatureField(container, 'rules'), '规则 JSON');
  const variants = parseJsonField(readFeatureField(container, 'variants'), '变体 JSON');
  const rollout = parseJsonField(readFeatureField(container, 'rollout'), '灰度 JSON');

  return {
    ...current,
    id,
    appId: getCurrentAppId(),
    key: nextKey,
    name: `${nextKey}.json`,
    description: readFeatureField(container, 'description').trim(),
    environment: selectedEnvironment,
    cluster: selectedCluster,
    group: selectedGroup,
    type: normalizeFeatureFlagType(readFeatureField(container, 'type')),
    enabled: readFeatureField(container, 'enabled') === 'true',
    defaultValue: defaultValue.ok ? defaultValue.value : current.defaultValue,
    rules: rules.ok ? rules.value : current.rules,
    variants: variants.ok ? variants.value : current.variants,
    rollout: rollout.ok ? rollout.value : current.rollout,
    content: createFeatureFlagContent(nextKey, {
      defaultValue: defaultValue.ok ? defaultValue.value : current.defaultValue,
      rules: rules.ok ? rules.value : current.rules,
      variants: variants.ok ? variants.value : current.variants,
      rollout: rollout.ok ? rollout.value : current.rollout,
    }),
    version: readFeatureField(container, 'version') || current.version,
    status: readFeatureField(container, 'status') === 'published' ? 'published' : 'draft',
    validationIssues: [...defaultValue.issues, ...rules.issues, ...variants.issues, ...rollout.issues],
  };
}

function readField(container: HTMLElement, field: string): string {
  const target = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    `[data-config-field="${field}"]`,
  );

  return target?.value ?? '';
}

function readFeatureField(container: HTMLElement, field: string): string {
  const target = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    `[data-feature-field="${field}"]`,
  );

  return target?.value ?? '';
}

function validateRecord(record: AppConfigRecord): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!record.name) {
    issues.push({ line: 1, message: '配置名称不能为空。' });
  }

  if (!record.environment) {
    issues.push({ line: 1, message: '环境不能为空。' });
  }

  if (!isSupportedEnvironment(record.environment)) {
    issues.push({ line: 1, message: '环境仅支持 dev、uat、pre、prod。' });
  }

  if (!record.cluster) {
    issues.push({ line: 1, message: '集群不能为空。' });
  }

  if (!record.group) {
    issues.push({ line: 1, message: '配置组不能为空。' });
  }

  if (!record.content.trim()) {
    issues.push({ line: 1, message: '配置内容不能为空。' });
  }

  issues.push(...validateContent(record.format, record.content));

  if (issues.length > 0) {
    return createValidationResult(false, `${renderFormatLabel(record.format)} 校验未通过。`, issues);
  }

  return createValidationResult(true, `${renderFormatLabel(record.format)} 校验通过。`);
}

function validateFeatureFlag(flag: FeatureFlagRecord): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!flag.key) {
    issues.push({ line: 1, message: 'Flag Key 不能为空。' });
  }

  if (flag.key && !/^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/.test(flag.key)) {
    issues.push({ line: 1, message: 'Flag Key 建议使用小写点分命名，例如 checkout.new-flow。' });
  }

  if (!isSupportedEnvironment(flag.environment)) {
    issues.push({ line: 1, message: '环境仅支持 dev、uat、pre、prod。' });
  }

  if (!flag.cluster) {
    issues.push({ line: 1, message: '集群不能为空。' });
  }

  if (!flag.group) {
    issues.push({ line: 1, message: '配置组不能为空。' });
  }

  issues.push(...(flag.validationIssues ?? []));

  if (flag.type === 'BOOLEAN' && typeof flag.defaultValue !== 'boolean') {
    issues.push({ line: 1, message: 'BOOLEAN 类型的默认值必须是 true 或 false。' });
  }

  if (flag.type === 'STRING' && typeof flag.defaultValue !== 'string') {
    issues.push({ line: 1, message: 'STRING 类型的默认值必须是字符串。' });
  }

  if (flag.type === 'NUMBER' && typeof flag.defaultValue !== 'number') {
    issues.push({ line: 1, message: 'NUMBER 类型的默认值必须是数字。' });
  }

  if (issues.length > 0) {
    return createValidationResult(false, 'Feature Flag 策略校验未通过。', issues);
  }

  return createValidationResult(true, 'Feature Flag 策略校验通过。');
}

function validateContent(format: ConfigFormat, content: string): ValidationIssue[] {
  if (format === 'json') {
    return validateJson(content);
  }

  if (format === 'yaml') {
    return validateYaml(content);
  }

  if (format === 'properties') {
    return validateProperties(content);
  }

  if (format === 'toml') {
    return validateToml(content);
  }

  return [];
}

function validateJson(content: string): ValidationIssue[] {
  try {
    JSON.parse(content);
    return [];
  } catch (error) {
    return [{ line: extractJsonErrorLine(content, error), message: error instanceof Error ? error.message : 'JSON 解析失败。' }];
  }
}

function parseJsonField(content: string, label: string): JsonParseResult {
  const normalized = content.trim();

  if (!normalized) {
    return { ok: false, value: undefined, issues: [{ line: 1, message: `${label} 不能为空。` }] };
  }

  try {
    return { ok: true, value: JSON.parse(normalized), issues: [] };
  } catch (error) {
    return {
      ok: false,
      value: undefined,
      issues: [
        {
          line: extractJsonErrorLine(content, error),
          message: `${label} 解析失败：${error instanceof Error ? error.message : '非法 JSON。'}`,
        },
      ],
    };
  }
}

function stringifyJsonValue(value: unknown, fallback: unknown): string {
  return JSON.stringify(value === undefined ? fallback : value, null, 2);
}

function writeFeatureJsonField(container: HTMLElement, field: string, value: unknown): void {
  const target = container.querySelector<HTMLTextAreaElement>(`[data-feature-field="${field}"]`);

  if (target) {
    target.value = stringifyJsonValue(value, null);
  }
}

function createFeatureFlagContent(
  key: string,
  strategy: Pick<FeatureFlagRecord, 'defaultValue' | 'rules' | 'variants' | 'rollout'>,
): string {
  return JSON.stringify(
    {
      key,
      defaultValue: strategy.defaultValue,
      rules: strategy.rules,
      variants: strategy.variants,
      rollout: strategy.rollout,
    },
    null,
    2,
  );
}

function validateYaml(content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  splitLines(content).forEach((rawLine, index) => {
    const line = rawLine.trim();
    const lineNumber = index + 1;

    if (!line || line.startsWith('#')) {
      return;
    }

    if (rawLine.includes('\t')) {
      issues.push({ line: lineNumber, message: 'YAML 缩进不能使用 tab，请使用空格。' });
    }

    if (/^\s*-\s+/.test(rawLine)) {
      return;
    }

    if (!/^[A-Za-z0-9_.-][A-Za-z0-9_.-]*\s*:($|\s+.+)/.test(line)) {
      issues.push({ line: lineNumber, message: 'YAML 行需要使用 key: value 或列表项格式。' });
    }
  });

  return [...issues, ...validateBalancedPairs(content, 'YAML')];
}

function validateProperties(content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  splitLines(content).forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line || line.startsWith('#') || line.startsWith('!')) {
      return;
    }

    if (!/^([^:=\s][^:=]*?)\s*[:=]\s*(.*)$/.test(line)) {
      issues.push({ line: index + 1, message: 'Properties 行需要使用 key=value 或 key: value 格式。' });
    }
  });

  return issues;
}

function validateToml(content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  splitLines(content).forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) {
      return;
    }

    if (/^\[[A-Za-z0-9_.-]+]$/.test(line)) {
      return;
    }

    const assignment = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);

    if (!assignment) {
      issues.push({ line: index + 1, message: 'TOML 行需要使用 [section] 或 key = value 格式。' });
      return;
    }

    if (!isValidTomlValue(assignment[2])) {
      issues.push({ line: index + 1, message: 'TOML value 需要是字符串、数字、布尔值、数组或内联对象。' });
    }
  });

  return [...issues, ...validateBalancedPairs(content, 'TOML')];
}

function formatContent(format: ConfigFormat, content: string): FormatResult {
  const issues = validateContent(format, content);

  if (issues.length > 0) {
    return { ok: false, content, issues };
  }

  if (format === 'json') {
    return { ok: true, content: `${JSON.stringify(JSON.parse(content), null, 2)}\n`, issues: [] };
  }

  if (format === 'properties') {
    return { ok: true, content: formatProperties(content), issues: [] };
  }

  if (format === 'toml') {
    return { ok: true, content: formatToml(content), issues: [] };
  }

  return { ok: true, content: normalizePlainText(content), issues: [] };
}

function formatProperties(content: string): string {
  return `${splitLines(content)
    .map((rawLine) => {
      const line = rawLine.trim();

      if (!line || line.startsWith('#') || line.startsWith('!')) {
        return line;
      }

      const separator = line.includes('=') ? '=' : ':';
      const [key, ...value] = line.split(separator);
      return `${key.trim()}=${value.join(separator).trim()}`;
    })
    .join('\n')}\n`;
}

function formatToml(content: string): string {
  return `${splitLines(content)
    .map((rawLine) => {
      const line = rawLine.trim();

      if (!line || line.startsWith('#') || line.startsWith('[')) {
        return line;
      }

      const [key, ...value] = line.split('=');
      return `${key.trim()} = ${value.join('=').trim()}`;
    })
    .join('\n')}\n`;
}

function normalizePlainText(content: string): string {
  return `${splitLines(content)
    .map((line) => line.replace(/\s+$/g, ''))
    .join('\n')}\n`;
}

function isValidTomlValue(value: string): boolean {
  const normalized = value.trim();

  return (
    /^".*"$/.test(normalized) ||
    /^'.*'$/.test(normalized) ||
    /^(true|false)$/.test(normalized) ||
    /^-?\d+(\.\d+)?$/.test(normalized) ||
    /^\[.*]$/.test(normalized) ||
    /^{.*}$/.test(normalized)
  );
}

function validateBalancedPairs(content: string, label: string): ValidationIssue[] {
  const pairs: Array<[string, string]> = [
    ['{', '}'],
    ['[', ']'],
    ['(', ')'],
  ];
  const issues: ValidationIssue[] = [];

  pairs.forEach(([open, close]) => {
    const openCount = countCharacters(content, open);
    const closeCount = countCharacters(content, close);

    if (openCount !== closeCount) {
      issues.push({ line: 1, message: `${label} 中 ${open}${close} 数量不匹配。` });
    }
  });

  return issues;
}

function countCharacters(content: string, char: string): number {
  return [...content].filter((item) => item === char).length;
}

function splitLines(content: string): string[] {
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

function extractJsonErrorLine(content: string, error: unknown): number {
  if (!(error instanceof Error)) {
    return 1;
  }

  const positionMatch = error.message.match(/position\s+(\d+)/i);

  if (!positionMatch) {
    return 1;
  }

  const position = Number(positionMatch[1]);
  return splitLines(content.slice(0, position)).length;
}

function upsertRecord(record: AppConfigRecord): void {
  const index = records.findIndex((item) => item.id === record.id);

  if (index >= 0) {
    records = records.map((item) => (item.id === record.id ? record : item));
  } else {
    records = [record, ...records];
  }

  selectedRecordId = record.id;
  saveRecords();
  syncSelectedRecordInLocation(record.id);
}

function syncStateFromLocation(): void {
  const recordId = readSelectedIdFromLocation();
  const record = recordId ? records.find((item) => item.id === recordId) : undefined;

  if (record) {
    selectedEnvironment = normalizeEnvironment(record.environment);
    selectedCluster = record.cluster;
    selectedGroup = normalizeGroupName(record.group);
    selectedRecordId = record.id;
    saveScope();
    return;
  }

  const clusters = findClustersForEnvironment(selectedEnvironment);

  if (!clusters.includes(selectedCluster)) {
    selectedCluster = clusters[0] ?? 'default';
    saveScope();
  }

  const groups = findGroups(selectedGroup);

  if (!groups.includes(selectedGroup)) {
    selectedGroup = groups[0] ?? 'default';
    saveScope();
  }
}

function syncSelectedRecordInLocation(recordId: string): void {
  const params = new URLSearchParams(window.location.search);

  if (recordId) {
    params.set('configId', recordId);
  } else {
    params.delete('configId');
  }

  const nextUrl = `${window.location.pathname}?${params.toString()}`;

  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState({}, '', nextUrl);
  }
}

function readSelectedIdFromLocation(): string | undefined {
  return new URLSearchParams(window.location.search).get('configId') ?? undefined;
}

function syncSelectedFeatureFlagInLocation(flagKey: string): void {
  const params = new URLSearchParams(window.location.search);

  if (flagKey) {
    params.set('flagKey', flagKey);
  } else {
    params.delete('flagKey');
  }

  const nextUrl = `${window.location.pathname}?${params.toString()}`;

  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState({}, '', nextUrl);
  }
}

function readSelectedFeatureFlagFromLocation(): string | undefined {
  return new URLSearchParams(window.location.search).get('flagKey') ?? undefined;
}

function findScopedRecords(): AppConfigRecord[] {
  return records.filter(
    (record) =>
      record.environment === selectedEnvironment &&
      record.cluster === selectedCluster &&
      normalizeGroupName(record.group) === selectedGroup,
  );
}

function findScopedFeatureFlags(): FeatureFlagRecord[] {
  return featureFlags.filter(
    (flag) =>
      flag.environment === selectedEnvironment &&
      flag.cluster === selectedCluster &&
      normalizeGroupName(flag.group) === selectedGroup,
  );
}

function findEnvironments(): string[] {
  return environmentOptions;
}

function findClustersForEnvironment(environment: string, fallback = selectedCluster || 'default'): string[] {
  const normalizedEnvironment = normalizeEnvironment(environment);
  const scopedClusters = scopeOptions.clustersByEnvironment[normalizedEnvironment] ?? [];
  const recordClusters = records.filter((record) => record.environment === normalizedEnvironment).map((record) => record.cluster);
  const flagClusters = featureFlags.filter((flag) => flag.environment === normalizedEnvironment).map((flag) => flag.cluster);
  const clusters = [...scopedClusters, ...recordClusters, ...flagClusters];
  return uniqueValues(clusters, fallback);
}

function findGroups(fallback = selectedGroup || 'default'): string[] {
  const scopedGroups = scopeOptions.groups.map(normalizeGroupName);
  const recordGroups = records.map((record) => normalizeGroupName(record.group));
  const flagGroups = featureFlags.map((flag) => normalizeGroupName(flag.group));
  return uniqueValues([...scopedGroups, ...recordGroups, ...flagGroups, ...customGroups], fallback);
}

function uniqueValues(values: string[], fallback: string): string[] {
  const normalized = values.map((value) => value.trim()).filter(Boolean);
  const unique = Array.from(new Set(normalized));

  if (fallback && !unique.includes(fallback)) {
    unique.push(fallback);
  }

  return unique.length > 0 ? unique : ['default'];
}

function loadScopeValue(key: string, fallback: string): string {
  return localStorage.getItem(key)?.trim() || fallback;
}

function loadEnvironmentValue(key: string, fallback: string): ConfigEnvironment {
  return normalizeEnvironment(localStorage.getItem(key) ?? fallback);
}

function saveScope(): void {
  localStorage.setItem(environmentStorageKey, selectedEnvironment);
  localStorage.setItem(clusterStorageKey, selectedCluster);
  localStorage.setItem(groupStorageKey, selectedGroup);
}

function getSelectedRecord(): AppConfigRecord {
  const selected = findScopedRecords().find((record) => record.id === selectedRecordId);

  if (selected) {
    return selected;
  }

  const firstScopedRecord = findScopedRecords()[0];

  if (firstScopedRecord) {
    selectedRecordId = firstScopedRecord.id;
    syncSelectedRecordInLocation(firstScopedRecord.id);
    return firstScopedRecord;
  }

  if (records.length === 0) {
    const record = createBlankRecord(undefined, selectedEnvironment, selectedCluster, selectedGroup);
    records = [record];
    selectedRecordId = record.id;
    saveRecords();
    syncSelectedRecordInLocation(record.id);
    return record;
  }

  const record = createBlankRecord(undefined, selectedEnvironment, selectedCluster, selectedGroup);
  records = [record, ...records];
  selectedRecordId = record.id;
  saveRecords();
  syncSelectedRecordInLocation(record.id);
  return record;
}

function getSelectedFeatureFlag(): FeatureFlagRecord {
  const selected = findScopedFeatureFlags().find((flag) => flag.key === selectedFeatureFlagKey);

  if (selected) {
    return selected;
  }

  const firstScopedFlag = findScopedFeatureFlags()[0];

  if (firstScopedFlag) {
    selectedFeatureFlagKey = firstScopedFlag.key;
    syncSelectedFeatureFlagInLocation(firstScopedFlag.key);
    return firstScopedFlag;
  }

  if (featureFlags.length === 0) {
    const flag = createBlankFeatureFlag(undefined, selectedEnvironment, selectedCluster, selectedGroup);
    featureFlags = [flag];
    selectedFeatureFlagKey = flag.key;
    saveFeatureFlags();
    syncSelectedFeatureFlagInLocation(flag.key);
    return flag;
  }

  const flag = createBlankFeatureFlag(undefined, selectedEnvironment, selectedCluster, selectedGroup);
  featureFlags = [flag, ...featureFlags];
  selectedFeatureFlagKey = flag.key;
  saveFeatureFlags();
  syncSelectedFeatureFlagInLocation(flag.key);
  return flag;
}

function loadRecords(): AppConfigRecord[] {
  const stored = localStorage.getItem(storageKey);

  if (!stored) {
    return createDefaultRecords();
  }

  try {
    const parsed = JSON.parse(stored) as AppConfigRecord[];

    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map(normalizeRecord);
    }
  } catch {
    return createDefaultRecords();
  }

  return createDefaultRecords();
}

function saveRecords(): void {
  localStorage.setItem(storageKey, JSON.stringify(records));
}

function loadFeatureFlags(): FeatureFlagRecord[] {
  const stored = localStorage.getItem(featureFlagStorageKey);

  if (!stored) {
    return createDefaultFeatureFlags();
  }

  try {
    const parsed = JSON.parse(stored) as FeatureFlagRecord[];

    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map(normalizeFeatureFlag);
    }
  } catch {
    return createDefaultFeatureFlags();
  }

  return createDefaultFeatureFlags();
}

function saveFeatureFlags(): void {
  localStorage.setItem(featureFlagStorageKey, JSON.stringify(featureFlags));
}

function normalizeRecord(record: AppConfigRecord): AppConfigRecord {
  const environment = normalizeEnvironment(record.environment);
  const group = normalizeGroupName(record.group || 'default');

  return {
    ...createBlankRecord(record.id, environment, record.cluster, group),
    ...record,
    environment,
    group,
    format: normalizeFormat(record.format),
    formatLocked: Boolean(record.formatLocked || record.status === 'published'),
    status: record.status === 'published' ? 'published' : 'draft',
  };
}

function normalizeFeatureFlag(flag: FeatureFlagRecord): FeatureFlagRecord {
  const environment = normalizeEnvironment(flag.environment);
  const group = normalizeGroupName(flag.group || 'feature-flags.default');
  const normalized: FeatureFlagRecord = {
    ...createBlankFeatureFlag(flag.id, environment, flag.cluster, group),
    ...flag,
    environment,
    group,
    key: normalizeFeatureFlagKey(flag.key || flag.id || 'feature.new-flag'),
    type: normalizeFeatureFlagType(flag.type),
    enabled: Boolean(flag.enabled),
    defaultValue: flag.defaultValue ?? false,
    rules: flag.rules ?? [],
    variants: flag.variants ?? null,
    rollout: flag.rollout ?? null,
    content: flag.content || createFeatureFlagContent(flag.key || flag.id || 'feature.new-flag', {
      defaultValue: flag.defaultValue ?? false,
      rules: flag.rules ?? [],
      variants: flag.variants ?? null,
      rollout: flag.rollout ?? null,
    }),
    status: flag.status === 'published' ? 'published' : 'draft',
    validationIssues: [],
  };

  return normalized;
}

function buildAppScopeQuery(): URLSearchParams {
  return new URLSearchParams({
    appId: getCurrentAppId(),
    environment: selectedEnvironment,
    cluster: selectedCluster,
    group: selectedGroup,
  });
}

function applyScopeResponse(response: AppConfigScopeResponse): void {
  scopeOptions = {
    environments: response.environments?.map(normalizeEnvironment) ?? environmentOptions,
    clustersByEnvironment: normalizeClustersByEnvironment(response.clustersByEnvironment ?? {}),
    groups: response.groups?.map(normalizeGroupName).filter(Boolean) ?? ['default'],
  };

  if (!findClustersForEnvironment(selectedEnvironment).includes(selectedCluster)) {
    selectedCluster = findClustersForEnvironment(selectedEnvironment, 'default')[0] ?? 'default';
  }

  if (!findGroups(selectedGroup).includes(selectedGroup)) {
    selectedGroup = findGroups('default')[0] ?? 'default';
  }

  saveScope();
}

function createScopeOptions(configRecords: AppConfigRecord[], flags: FeatureFlagRecord[]): AppConfigScopeResponse {
  const clustersByEnvironment = environmentOptions.reduce<Record<string, string[]>>((result, environment) => {
    const clusters = [
      ...configRecords.filter((record) => normalizeEnvironment(record.environment) === environment).map((record) => record.cluster),
      ...flags.filter((flag) => normalizeEnvironment(flag.environment) === environment).map((flag) => flag.cluster),
    ];
    result[environment] = uniqueValues(clusters, 'default');
    return result;
  }, {});

  return {
    environments: environmentOptions,
    clustersByEnvironment,
    groups: uniqueValues(
      [...configRecords.map((record) => record.group), ...flags.map((flag) => flag.group), ...customGroups],
      'default',
    ),
  };
}

function normalizeClustersByEnvironment(value: Record<string, string[]>): Record<string, string[]> {
  return Object.entries(value).reduce<Record<string, string[]>>((result, [environment, clusters]) => {
    result[normalizeEnvironment(environment)] = uniqueValues(clusters, 'default');
    return result;
  }, {});
}

function mergeScopedRecords(current: AppConfigRecord[], scopedRecords: AppConfigRecord[]): AppConfigRecord[] {
  const outsideScope = current.filter(
    (record) =>
      record.environment !== selectedEnvironment ||
      record.cluster !== selectedCluster ||
      normalizeGroupName(record.group) !== selectedGroup,
  );
  return [...scopedRecords, ...outsideScope];
}

function mergeScopedFeatureFlags(current: FeatureFlagRecord[], scopedFlags: FeatureFlagRecord[]): FeatureFlagRecord[] {
  const outsideScope = current.filter(
    (flag) =>
      flag.environment !== selectedEnvironment ||
      flag.cluster !== selectedCluster ||
      normalizeGroupName(flag.group) !== selectedGroup,
  );
  return [...scopedFlags, ...outsideScope];
}

function isLocalRecord(record: AppConfigRecord): boolean {
  return record.id.startsWith('config-');
}

function isLocalFeatureFlag(flag: FeatureFlagRecord): boolean {
  return flag.id.startsWith('feature-');
}

function isFeatureFlagKeyLocked(flag: FeatureFlagRecord): boolean {
  return !isLocalFeatureFlag(flag) || flag.status === 'published';
}

function isRecordInGroup(record: AppConfigRecord, group: string): boolean {
  return (
    record.environment === selectedEnvironment &&
    record.cluster === selectedCluster &&
    normalizeGroupName(record.group) === normalizeGroupName(group)
  );
}

function isFeatureFlagInGroup(flag: FeatureFlagRecord, group: string): boolean {
  return (
    flag.environment === selectedEnvironment &&
    flag.cluster === selectedCluster &&
    normalizeGroupName(flag.group) === normalizeGroupName(group)
  );
}

function toFeatureFlagPayload(flag: FeatureFlagRecord): Record<string, unknown> {
  return {
    id: flag.id,
    appId: getCurrentAppId(),
    key: flag.key,
    description: flag.description,
    environment: flag.environment || selectedEnvironment,
    cluster: flag.cluster || selectedCluster,
    group: flag.group || selectedGroup,
    type: flag.type,
    enabled: flag.enabled,
    defaultValue: flag.defaultValue,
    rules: flag.rules,
    variants: flag.variants,
    rollout: flag.rollout,
    content: flag.content,
    updatedBy: getCurrentUserName(),
    reason: readFeatureReason(),
  };
}

function readFeatureReason(): string {
  return document.querySelector<HTMLInputElement>('[data-feature-field="reason"]')?.value.trim() ?? '';
}

function upsertFeatureFlag(flag: FeatureFlagRecord): void {
  const index = featureFlags.findIndex((item) => item.key === flag.key || item.id === flag.id);

  if (index >= 0) {
    featureFlags = featureFlags.map((item) => (item.key === flag.key || item.id === flag.id ? flag : item));
  } else {
    featureFlags = [flag, ...featureFlags];
  }

  selectedFeatureFlagKey = flag.key;
  saveFeatureFlags();
  syncSelectedFeatureFlagInLocation(flag.key);
}

function loadCustomGroups(): string[] {
  const stored = localStorage.getItem(groupOptionsStorageKey);

  if (!stored) {
    return [];
  }

  try {
    const parsed = JSON.parse(stored) as string[];
    return Array.isArray(parsed) ? parsed.map(normalizeGroupName).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function saveCustomGroups(): void {
  localStorage.setItem(groupOptionsStorageKey, JSON.stringify(customGroups));
}

function ensureCustomGroup(group: string): void {
  const normalized = normalizeGroupName(group);

  if (!normalized || findGroups('').includes(normalized)) {
    return;
  }

  customGroups = [...customGroups, normalized];
  saveCustomGroups();
}

function removeCustomGroup(group: string): void {
  const normalized = normalizeGroupName(group);
  customGroups = customGroups.filter((item) => item !== normalized);
  saveCustomGroups();
}

function createDefaultRecords(): AppConfigRecord[] {
  const now = createTimestamp();

  return [
    {
      id: 'app-config-json',
      name: 'order-service.json',
      description: '订单服务运行参数。',
      environment: 'prod',
      cluster: 'cn-east-1',
      group: 'payments',
      format: 'json',
      formatLocked: true,
      content: '{\n  "featureFlags": {\n    "riskControl": true,\n    "newCheckout": false\n  },\n  "timeoutMs": 1500\n}\n',
      version: 'v3',
      status: 'published',
      updatedBy: 'platform',
      updatedAt: now,
      publishedAt: now,
    },
    {
      id: 'app-config-yaml',
      name: 'payment-gateway.yaml',
      description: '支付网关灰度配置。',
      environment: 'pre',
      cluster: 'cn-east-1',
      group: 'payments',
      format: 'yaml',
      formatLocked: false,
      content: 'gateway:\n  timeoutMs: 1200\n  retry: 2\nroutes:\n  - checkout\n  - refund\n',
      version: 'v1',
      status: 'draft',
      updatedBy: 'xiaoy',
      updatedAt: now,
    },
    {
      id: 'app-config-properties',
      name: 'inventory.properties',
      description: '库存服务线程池配置。',
      environment: 'prod',
      cluster: 'default',
      group: 'inventory',
      format: 'properties',
      formatLocked: true,
      content: 'pool.size=32\npool.queue=2048\ncache.enabled=true\n',
      version: 'v2',
      status: 'published',
      updatedBy: 'platform',
      updatedAt: now,
      publishedAt: now,
    },
    {
      id: 'app-config-toml',
      name: 'search.toml',
      description: '检索服务实验配置。',
      environment: 'dev',
      cluster: 'default',
      group: 'search',
      format: 'toml',
      formatLocked: false,
      content: '[experiment]\nenabled = true\nsampleRate = 0.2\nowner = "search-team"\n',
      version: 'v1',
      status: 'draft',
      updatedBy: 'xiaoy',
      updatedAt: now,
    },
    {
      id: 'app-config-txt',
      name: 'notice.txt',
      description: '应用侧文本公告。',
      environment: 'prod',
      cluster: 'default',
      group: 'default',
      format: 'txt',
      formatLocked: true,
      content: 'StellCloud maintenance window: Sunday 02:00-03:00.\n',
      version: 'v1',
      status: 'published',
      updatedBy: 'platform',
      updatedAt: now,
      publishedAt: now,
    },
  ];
}

function createDefaultFeatureFlags(): FeatureFlagRecord[] {
  const now = createTimestamp();

  return [
    {
      id: 'feature.checkout.new-flow',
      appId: defaultAppId,
      key: 'checkout.new-flow',
      name: 'checkout.new-flow.json',
      description: '结算新流程灰度开关，支持按组织和百分比逐步放量。',
      environment: 'prod',
      cluster: 'default',
      group: 'feature-flags.checkout',
      type: 'BOOLEAN',
      enabled: true,
      defaultValue: false,
      rules: [
        {
          name: 'uat-team',
          conditions: [{ attribute: 'organization', operator: 'in', values: ['stellhub'] }],
          value: true,
        },
      ],
      variants: null,
      rollout: {
        percentage: 20,
        stickiness: 'userId',
      },
      content: '{\n  "key": "checkout.new-flow"\n}',
      version: 'v1',
      status: 'draft',
      updatedBy: 'xiaoy',
      updatedAt: now,
    },
  ];
}

function createBlankRecord(id = createRecordId(), environment = 'dev', cluster = 'default', group = 'default'): AppConfigRecord {
  return {
    id,
    appId: getCurrentAppId(),
    name: 'new-config.yaml',
    description: '',
    environment,
    cluster,
    group: normalizeGroupName(group),
    format: 'yaml',
    formatLocked: false,
    content: 'app:\n  enabled: true\n',
    version: 'v1',
    status: 'draft',
    updatedBy: getCurrentUserName(),
    updatedAt: createTimestamp(),
  };
}

function createBlankFeatureFlag(
  id = createFeatureFlagId(),
  environment = 'dev',
  cluster = 'default',
  group = 'feature-flags.default',
): FeatureFlagRecord {
  const key = `feature.${Date.now().toString(36)}`;
  const strategy = {
    defaultValue: false,
    rules: [],
    variants: null,
    rollout: {
      percentage: 0,
      stickiness: 'userId',
    },
  };

  return {
    id,
    appId: getCurrentAppId(),
    key,
    name: `${key}.json`,
    description: '',
    environment,
    cluster,
    group: normalizeGroupName(group),
    type: 'BOOLEAN',
    enabled: false,
    ...strategy,
    content: createFeatureFlagContent(key, strategy),
    version: 'v1',
    status: 'draft',
    updatedBy: getCurrentUserName(),
    updatedAt: createTimestamp(),
    validationIssues: [],
  };
}

function createRecordId(): string {
  return `config-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createFeatureFlagId(): string {
  return `feature-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createTimestamp(): string {
  return new Date().toLocaleString();
}

function getCurrentAppId(): string {
  const queryValue = new URLSearchParams(window.location.search).get('appId');
  const storedValue = localStorage.getItem(appIdStorageKey);
  return normalizeAppId(queryValue ?? storedValue ?? defaultAppId);
}

function getCurrentUserName(): string {
  return localStorage.getItem(userNameStorageKey)?.trim() || defaultUserName;
}

function normalizeAppId(value: string): string {
  const normalized = value.trim();
  const segments = normalized.split('.');

  if (segments.length === 5 && segments.every((segment) => segment.length > 0)) {
    return normalized;
  }

  return defaultAppId;
}

function normalizeGroupName(value: string): string {
  return value.trim().replace(/\s+/g, '-').toLowerCase() || 'default';
}

function normalizeFormat(value: string): ConfigFormat {
  return formatOptions.some((format) => format.value === value) ? (value as ConfigFormat) : 'yaml';
}

function normalizeFeatureFlagType(value: string): FeatureFlagType {
  return featureFlagTypeOptions.some((type) => type.value === value) ? (value as FeatureFlagType) : 'BOOLEAN';
}

function normalizeFeatureFlagKey(value: string): string {
  return value.trim().toLowerCase() || `feature.${Date.now().toString(36)}`;
}

function normalizeEnvironment(value: string): ConfigEnvironment {
  const normalized = value.trim().toLowerCase();

  if (normalized === 'staging') {
    return 'pre';
  }

  return environmentOptions.includes(normalized as ConfigEnvironment) ? (normalized as ConfigEnvironment) : 'prod';
}

function isSupportedEnvironment(value: string): boolean {
  return environmentOptions.includes(value.trim().toLowerCase() as ConfigEnvironment);
}

function renderFormatLabel(format: ConfigFormat): string {
  return formatOptions.find((item) => item.value === format)?.label ?? format.toUpperCase();
}

function renderStatusLabel(status: ConfigStatus): string {
  return status === 'published' ? '已发布' : '草稿';
}

function loadConfigMode(): ConfigMode {
  return localStorage.getItem(modeStorageKey) === 'feature-flags' ? 'feature-flags' : 'files';
}

function saveConfigMode(): void {
  localStorage.setItem(modeStorageKey, activeMode);
}

function createValidationResult(ok: boolean, message: string, issues: ValidationIssue[] = []): ValidationResult {
  return { ok, message, issues };
}
