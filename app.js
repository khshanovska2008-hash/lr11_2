import { supabaseConfig } from './config.js';
import { demoNodes } from './demo.js';

const table = 'mediacenter_nodes';
const columns = 'id, name, node_type, segment';
const storageKey = 'mediacenter-lab11-connection';
const collator = new Intl.Collator('uk', { sensitivity: 'base', numeric: true });
const byId = (id) => document.getElementById(id);
const status = byId('status');
const list = byId('nodes');
const search = byId('search');
const typeFilter = byId('type-filter');
const sort = byId('sort');
const retry = byId('retry');
const settings = byId('settings');
const form = byId('node-form');
const formStatus = byId('form-status');
const submit = form.querySelector('[type="submit"]');
const dialog = byId('connection');
const connectionForm = byId('connection-form');
const connectionStatus = byId('connection-status');
const connectionSubmit = connectionForm.querySelector('[type="submit"]');
const cancel = byId('cancel');
const demo = byId('demo');

let config = readConfig();
let client;
let nodes = [];
let demonstration = [...demoNodes];
let catalogState = 'loading';

function parseConfig(url, key) {
  const endpoint = new URL(url.trim());
  const publicKey = key.trim();
  if (endpoint.protocol !== 'https:' || endpoint.pathname !== '/' || endpoint.search || endpoint.hash ||
      endpoint.username || endpoint.password || !/^sb_publishable_[\w-]+$/.test(publicKey)) {
    throw new Error('Вкажіть HTTPS-адресу проєкту та ключ формату sb_publishable_…');
  }
  return { url: endpoint.origin, key: publicKey };
}

function readConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.demo) return null;
    const defaults = saved ?? supabaseConfig;
    if (defaults.url && defaults.key) return parseConfig(defaults.url, defaults.key);
  } catch (error) {
    console.warn('Налаштування Supabase недоступні.', error);
  }
  return null;
}

function saveConfig(value) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value ?? { demo: true }));
  } catch (error) {
    console.warn('Налаштування діють до перезавантаження сторінки.', error);
    return false;
  }
  return true;
}

async function createSupabase({ url, key }) {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function fetchNodes(db) {
  const rows = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from(table).select(columns).order('id')
      .range(offset, offset + pageSize - 1).abortSignal(AbortSignal.timeout(12000));
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

function showMessage(element, message, error = false) {
  element.textContent = message;
  element.dataset.error = String(error);
}

function updateMode() {
  byId('mode').textContent = config ? 'Supabase' : 'Демонстрація';
  byId('storage-note').textContent = config
    ? 'Нові вузли зберігаються в базі Supabase.'
    : 'У деморежимі записи зберігаються до перезавантаження сторінки.';
}

function displayNodes(records) {
  nodes = records;
  catalogState = 'ready';
  retry.hidden = true;
  const previous = typeFilter.value;
  const types = [...new Set(nodes.map((node) => node.node_type.trim()))].sort(collator.compare);
  typeFilter.replaceChildren(new Option('Усі типи', ''), ...types.map((type) => new Option(type, type)));
  if (types.includes(previous)) typeFilter.value = previous;
  render();
}

function render() {
  if (catalogState !== 'ready') return;
  const query = search.value.trim().toLocaleLowerCase('uk');
  const type = typeFilter.value;
  const order = sort.value;
  const rows = nodes.filter((node) => node.name.toLocaleLowerCase('uk').includes(query) &&
    (!type || node.node_type.trim() === type));
  rows.sort((a, b) => (order === 'id' ? 0 : collator.compare(a[order], b[order])) || a.id - b.id);

  const items = document.createDocumentFragment();
  for (const node of rows) {
    const item = document.createElement('li');
    for (const [className, value] of [['name', node.name], ['type', node.node_type], ['segment', node.segment]]) {
      const field = document.createElement('span');
      field.className = `node-${className}`;
      field.textContent = value;
      item.append(field);
    }
    items.append(item);
  }
  list.replaceChildren(items);
  const message = !nodes.length ? 'У каталозі ще немає вузлів.' :
    !rows.length ? 'За цими умовами вузлів не знайдено.' : `Показано ${rows.length} з ${nodes.length}`;
  showMessage(status, message);
}

function catalogError(error) {
  console.error('Помилка читання Supabase', error);
  catalogState = 'error';
  showMessage(status, 'Не вдалося завантажити каталог. Перевірте мережу й налаштування Supabase.', true);
  retry.hidden = false;
}

async function load() {
  catalogState = 'loading';
  submit.disabled = true;
  settings.disabled = true;
  retry.hidden = true;
  showMessage(status, 'Завантаження…');
  try {
    if (config) client ??= await createSupabase(config);
    displayNodes(config ? await fetchNodes(client) : demonstration);
  } catch (error) {
    catalogError(error);
  } finally {
    submit.disabled = catalogState !== 'ready';
    settings.disabled = false;
  }
}

search.addEventListener('input', render);
typeFilter.addEventListener('change', render);
sort.addEventListener('change', render);
retry.addEventListener('click', () => {
  if (!settings.disabled) load();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  const record = Object.fromEntries([...new FormData(form)].map(([field, value]) => [field, value.trim()]));
  if (Object.values(record).some((value) => !value || [...value].length > 150)) {
    showMessage(formStatus, 'Заповніть усі поля. Допустима довжина кожного поля від 1 до 150 символів.', true);
    return;
  }
  submit.disabled = true;
  settings.disabled = true;
  showMessage(formStatus, 'Збереження…');
  try {
    if (config) {
      const { data, error } = await client.from(table).insert(record).select(columns).single()
        .abortSignal(AbortSignal.timeout(12000));
      if (error) throw error;
      displayNodes([...nodes, data]);
    } else {
      demonstration = [...demonstration, { id: demonstration.length + 1, ...record }];
      displayNodes(demonstration);
    }
    form.reset();
    showMessage(formStatus, config ? 'Вузол збережено в Supabase.' : 'Вузол додано в деморежимі.');
  } catch (error) {
    console.error('Помилка запису Supabase', error);
    showMessage(formStatus, 'Supabase не підтвердив збереження. Перевірте каталог перед повторною спробою.', true);
    retry.hidden = false;
  } finally {
    submit.disabled = false;
    settings.disabled = false;
  }
});

settings.addEventListener('click', () => {
  connectionForm.elements.url.value = config?.url ?? '';
  connectionForm.elements.key.value = config?.key ?? '';
  showMessage(connectionStatus, '');
  dialog.showModal();
});
cancel.addEventListener('click', () => dialog.close());
demo.addEventListener('click', () => {
  config = null;
  client = undefined;
  const stored = saveConfig(null);
  updateMode();
  dialog.close();
  showMessage(formStatus, stored ? '' : 'Режим діє до перезавантаження сторінки.');
  load();
});
dialog.addEventListener('cancel', (event) => {
  if (connectionSubmit.disabled) event.preventDefault();
});
connectionForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (connectionSubmit.disabled) return;
  connectionSubmit.disabled = cancel.disabled = demo.disabled = true;
  showMessage(connectionStatus, 'Перевіряємо доступ до каталогу…');
  try {
    const candidate = parseConfig(connectionForm.elements.url.value, connectionForm.elements.key.value);
    const candidateClient = await createSupabase(candidate);
    const records = await fetchNodes(candidateClient);
    config = candidate;
    client = candidateClient;
    const stored = saveConfig(config);
    updateMode();
    displayNodes(records);
    dialog.close();
    submit.disabled = false;
    showMessage(formStatus, stored ? '' : 'Підключення діє до перезавантаження сторінки.');
  } catch (error) {
    console.error('Помилка підключення Supabase', error);
    showMessage(connectionStatus, 'Підключення не вдалося. Перевірте Project URL, Publishable key і чи виконано setup.sql.', true);
  } finally {
    connectionSubmit.disabled = cancel.disabled = demo.disabled = false;
  }
});

updateMode();
load();
