// 小さな DOM ヘルパー
type Attrs = Record<string, any>;
type Child = Node | string | null | undefined | false | Child[];

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el && typeof v !== 'string') (el as any)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  add(el, kids);
  return el;
}
function add(el: Node, kids: Child[]) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.appendChild(typeof k === 'string' ? document.createTextNode(k) : k);
  }
}

export const fmt = (v: number, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toString();

export function btn(text: string, on: () => void, cls = '') { return h('button', { class: 'btn ' + cls, onclick: (e: Event) => { e.preventDefault(); on(); } }, text); }
export const small = (t: string) => h('div', { class: 'small' }, t);
export const label = (t: string) => h('div', { class: 'label' }, t);
export const bold = (t: string) => h('div', { class: 'bold' }, t);
export const row = (...k: Child[]) => h('div', { class: 'row' }, ...k);
export const cols = (...k: Child[]) => h('div', { class: 'cols' }, ...k);
export const card = (...k: Child[]) => h('div', { class: 'card' }, ...k);

/** 数値入力（Enter/フォーカスアウト/スピンで反映） */
export function num(value: number, set: (v: number) => void, min = -1e9, max = 1e9, step = 0.5, digits = 2): HTMLInputElement {
  const i = h('input', { type: 'number', class: 'num', min, max, step, value: fmt(value, digits) });
  const apply = () => { let v = parseFloat(i.value); if (!isFinite(v)) return; v = Math.min(max, Math.max(min, v)); set(v); };
  i.addEventListener('change', apply);
  return i;
}
export function labeledNum(t: string, value: number, set: (v: number) => void, min?: number, max?: number, step?: number, digits?: number) {
  return h('label', { class: 'field' }, label(t), num(value, set, min, max, step, digits));
}
export function select<T extends string | number>(items: [T, string][], value: T, set: (v: T) => void): HTMLSelectElement {
  const s = h('select', {}, ...items.map(([v, t]) => h('option', { value: String(v), selected: v === value }, t)));
  s.addEventListener('change', () => { const it = items.find(([v]) => String(v) === s.value); if (it) set(it[0]); });
  return s;
}
export function labeledSelect<T extends string | number>(t: string, items: [T, string][], value: T, set: (v: T) => void) {
  return h('label', { class: 'field' }, label(t), select(items, value, set));
}
export function check(t: string, value: boolean, set: (v: boolean) => void) {
  const i = h('input', { type: 'checkbox', checked: value });
  i.addEventListener('change', () => set(i.checked));
  return h('label', { class: 'check' }, i, h('span', {}, t));
}
export function text(value: string, set: (v: string) => void, multiline = false) {
  const i = multiline ? h('textarea', { rows: 2 }) : h('input', { type: 'text' });
  (i as any).value = value;
  i.addEventListener('change', () => set((i as any).value));
  return i;
}

/** モーダル */
export function modal(title: string, body: Node, opts: { wide?: boolean; onClose?: () => void; footer?: Node[] } = {}) {
  const close = () => { back.remove(); opts.onClose?.(); };
  const box = h('div', { class: 'modal' + (opts.wide ? ' wide' : '') },
    h('div', { class: 'modal-head' }, h('div', { class: 'modal-title' }, title), h('button', { class: 'x', onclick: close, title: '閉じる' }, '×')),
    h('div', { class: 'modal-body' }, body),
    opts.footer ? h('div', { class: 'modal-foot' }, ...opts.footer) : null);
  const back = h('div', { class: 'modal-back', onmousedown: (e: MouseEvent) => { if (e.target === back) close(); } }, box);
  document.body.appendChild(back);
  return { close, box };
}
export function alertBox(title: string, msg: string) {
  const m = modal(title, h('div', { class: 'msg' }, msg), { footer: [btn('OK', () => m.close(), 'accent')] });
}

export function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise(res => {
    const i = h('input', { type: 'file', accept, multiple });
    i.addEventListener('change', () => res([...(i.files || [])]));
    i.click();
  });
}
export function download(name: string, data: Uint8Array | string, mime = 'application/octet-stream') {
  const blob = new Blob([data as BlobPart], { type: mime });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export function toast(msg: string) {
  const t = h('div', { class: 'toast' }, msg); document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3500);
}
