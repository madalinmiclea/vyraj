import { pageHead, panel, esc, button, alertBox, loader, formatInt } from '../ui/components';
import { seriesChart, bindSeriesChart } from '../ui/charts';
import { tx, locale } from '../i18n';
import { VIEWS } from '../app/shell';
import { ADMIN_KEY, PULSE_URL } from '../services/pulse';

interface Row { k: string | number; users: number }
interface Stats {
  daily: { day: string; views: number; users: number }[];
  pages: { n: string; views: number; users: number; avg: number | null }[];
  actions: { n: string; count: number; users: number }[];
  countries: Row[]; langs: Row[]; devices: Row[]; refs: Row[]; logged: Row[];
}

const ACTIONS: Record<string, string> = {
  login: tx('Login EVE'),
  share: tx('Share fit'),
  import: tx('Import fit'),
  export: tx('Export fit'),
  save: tx('Salvare fit'),
  demo: tx('Demo pornit'),
  lang: tx('Schimbare limbă'),
};

const regions = new Intl.DisplayNames([locale], { type: 'region' });
const country = (c: string) => { try { return c ? regions.of(c) ?? c : '—'; } catch { return c; } };
const duration = (ms: number | null) => {
  if (!ms) return '—';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

function table(head: string[], rows: (string | number)[][]) {
  if (!rows.length) return `<p class="dim small">${tx('Nimic încă')}</p>`;
  return `<div class="table-scroll"><table class="table compact"><thead><tr>${head.map((h, i) => `<th${i ? ' class="r"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="r mono"' : ''}>${typeof c === 'number' ? formatInt(c) : esc(c)}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div>`;
}

function stat(label: string, value: string, meta = '') {
  return `<div class="panel stat"><div class="stat-label"><i></i>${esc(label)}</div><div class="stat-value">${esc(value)}</div><div class="stat-meta">${esc(meta)}</div></div>`;
}

export function showAdmin(shell: HTMLElement) {
  const host = document.querySelector<HTMLElement>('.view')!.parentElement!;
  const el = document.createElement('div');
  el.className = 'view active';
  el.id = 'view-admin';
  host.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  host.append(el);
  shell.classList.add('no-sidebar');
  document.getElementById('topbarTitle')!.innerHTML = '<b>Admin</b>';
  document.title = 'Admin · Vyraj';
  let days = 30;

  function login(error = '') {
    el.innerHTML = `${pageHead('Admin', tx('Statistici de utilizare'))}
      ${panel({ body: `<form class="row-actions" data-admin-login>
        <input class="input" type="password" autocomplete="current-password" placeholder="${esc(tx('Parolă'))}" required>
        ${button(tx('Intră'), { attrs: 'type="submit"' })}
      </form>${error ? alertBox(error) : ''}` })}`;
    const form = el.querySelector<HTMLFormElement>('[data-admin-login]')!;
    form.querySelector('input')!.focus();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      localStorage.setItem(ADMIN_KEY, form.querySelector('input')!.value);
      load();
    });
  }

  async function load() {
    const key = localStorage.getItem(ADMIN_KEY);
    if (!key) return login();
    el.innerHTML = `${pageHead('Admin', tx('Statistici de utilizare'))}${loader(tx('Se încarcă...'))}`;
    let res: Response;
    try {
      res = await fetch(`${PULSE_URL}/s?days=${days}`, { headers: { authorization: `Bearer ${key}` }, cache: 'no-store' });
    } catch {
      el.innerHTML = `${pageHead('Admin', tx('Statistici de utilizare'))}${alertBox(tx('Serverul de statistici nu răspunde'))}`;
      return;
    }
    if (res.status === 401) { localStorage.removeItem(ADMIN_KEY); return login(tx('Parolă greșită')); }
    if (!res.ok) { el.innerHTML = `${pageHead('Admin', tx('Statistici de utilizare'))}${alertBox(`HTTP ${res.status}`)}`; return; }
    render(await res.json() as Stats);
  }

  function render(s: Stats) {
    const views = s.daily.reduce((a, d) => a + d.views, 0);
    const users = s.daily.reduce((a, d) => a + d.users, 0);
    const timed = s.pages.filter((p) => p.avg);
    const avg = timed.length ? timed.reduce((a, p) => a + (p.avg ?? 0) * p.views, 0) / timed.reduce((a, p) => a + p.views, 0) : null;
    const loggedIn = s.logged.find((r) => Number(r.k) === 1)?.users ?? 0;
    const loggedAll = s.logged.reduce((a, r) => a + r.users, 0);
    const pageName = (n: string) => VIEWS.find((v) => v.id === n)?.label ?? n;
    const points = s.daily.map((d) => ({ label: d.day.slice(5), value: d.users, bar: d.views }));
    const dim = (title: string, rows: Row[], name: (k: string) => string) => panel({ title, body: table([tx('Valoare'), tx('Vizitatori')], rows.map((r) => [name(String(r.k)), r.users])) });
    el.innerHTML = `${pageHead('Admin', tx('Statistici de utilizare'))}
      <div class="row-actions">
        ${[7, 30, 90].map((d) => `<button type="button" class="chip-btn ${d === days ? 'active' : ''}" data-days="${d}">${tx('{n} zile', { n: d })}</button>`).join('')}
        ${button(tx('Ieși'), { cls: 'ghost sm', attrs: 'data-admin-out' })}
      </div>
      <div class="stats">
        ${stat(tx('Vizite pagini'), formatInt(views))}
        ${stat(tx('Vizitatori pe zi'), formatInt(s.daily.length ? Math.round(users / s.daily.length) : 0), tx('Total zilnic: {n}', { n: formatInt(users) }))}
        ${stat(tx('Timp mediu pe pagină'), duration(avg))}
        ${stat(tx('Cu caracter EVE logat'), loggedAll ? `${Math.round((loggedIn / loggedAll) * 100)}%` : '—')}
      </div>
      ${panel({ title: tx('Pe zile'), body: points.length ? seriesChart(points, { bars: false }) : `<p class="dim small">${tx('Nimic încă')}</p>` })}
      ${panel({ title: tx('Pagini'), body: table([tx('Pagină'), tx('Vizite'), tx('Vizitatori'), tx('Timp mediu')], s.pages.map((p) => [pageName(p.n), p.views, p.users, duration(p.avg)])) })}
      ${panel({ title: tx('Acțiuni'), body: table([tx('Acțiune'), tx('De câte ori'), tx('Vizitatori')], s.actions.map((a) => [ACTIONS[a.n] ?? a.n, a.count, a.users])) })}
      <div class="stats">
        ${dim(tx('Țări'), s.countries, country)}
        ${dim(tx('Limbă'), s.langs, (k) => (k === 'ro' ? 'Română' : 'English'))}
        ${dim(tx('Dispozitiv'), s.devices, (k) => (k === 'm' ? tx('Mobil') : tx('Desktop')))}
        ${dim(tx('Vin de pe'), s.refs, (k) => k)}
      </div>`;
    bindSeriesChart(el, points, { barLabel: tx('Vizite'), valueLabel: tx('Vizitatori'), isk: false });
  }

  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const d = t.closest<HTMLElement>('[data-days]');
    if (d) { days = Number(d.dataset.days); load(); return; }
    if (t.closest('[data-admin-out]')) { localStorage.removeItem(ADMIN_KEY); login(); }
  });

  load();
}
