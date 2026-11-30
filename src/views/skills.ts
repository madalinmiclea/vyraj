import type { AppContext } from '../app/context';
import { Category, type TypeInfo } from '../data/sde';
import { loadStoredCharacters, upsertStoredCharacter } from '../character/characters';
import { loadJson, saveJson } from '../storage';
import { requirementTree, requirementsFor, alphaRaces } from '../character/requirements';
import { formatDuration, durationHtml, skillRank, spForLevel } from '../character/training';
import { typeIconUrl } from '../services/market';
import { badge, badgeHtml, copyText, emptyState, esc, formatInt, panel, searchField, toast, windowTitle } from '../ui/components';
import { icon } from '../ui/icons';
import { requirementTreeHtml, roman, showItemInfo, skillPlanText } from '../ui/itemInfo';
import { fold } from '../ui/fold';
import { tx, locale, lang } from '../i18n';
import { optimalRemap, ATTRIBUTE_KEYS } from '../character/remap';
import type { Attributes } from '../character/training';
import { renderImplantPlanner } from './implantPlanner';
import { exportMultibuy } from '../io/eft';
import { addItemToPlan, addToPlan, loadPlan, movePlan, planRows, planText, removeFromPlan, savePlan, setPlanLevel, type PlanEntry } from '../character/skillPlan';

const SKILL_GROUP_RO: Record<string, string> = {
  'Armor': 'Armură', 'Corporation Management': 'Management corporație', 'Drones': 'Drone', 'Electronic Systems': 'Sisteme electronice', 'Engineering': 'Inginerie',
  'Fleet Support': 'Suport flotă', 'Gunnery': 'Turele', 'Missiles': 'Rachete', 'Navigation': 'Navigație', 'Neural Enhancement': 'Îmbunătățire neurală',
  'Planet Management': 'Management planetar', 'Production': 'Producție', 'Resource Processing': 'Procesare resurse', 'Rigging': 'Rig-uri', 'Scanning': 'Scanare',
  'Science': 'Știință', 'Sequencing': 'Secvențiere', 'Shields': 'Scuturi', 'Social': 'Social', 'Spaceship Command': 'Comandă nave',
  'Structure Management': 'Management structuri', 'Subsystems': 'Subsisteme', 'Targeting': 'Țintire', 'Trade': 'Comerț',
};

export const skillGroupLabel = (g: string) => (lang === 'ro' ? SKILL_GROUP_RO[g] ?? g : g);

export function createSkillsView(el: HTMLElement, ctx: AppContext, side: HTMLElement, reqEl: HTMLElement) {
  const sde = ctx.sde;
  const skills = sde.typesInCategory(Category.Skill).sort((a, b) => a.name.localeCompare(b.name));
  const groups = new Map<string, TypeInfo[]>();
  for (const s of skills) {
    if (!groups.has(s.groupName)) groups.set(s.groupName, []);
    groups.get(s.groupName)!.push(s);
  }
  const groupNames = [...groups.keys()].sort((a, b) => skillGroupLabel(a).localeCompare(skillGroupLabel(b)));
  const searchable = [...sde.types.values()].filter((t) => t.marketGroupId).map((t) => ({ t, l: fold(t.name) }));
  const OPEN_KEY = 'eve-fit:ui:skill-groups';
  const openGroups = new Set(loadJson<string[]>(OPEN_KEY, []));
  let selectedItem: number | null = null;

  el.innerHTML = '<div id="skillPlan" class="stack"></div>';
  reqEl.innerHTML = `${panel({ title: tx('Cerințe pentru orice item'), body: `${searchField({ id: 'reqSearch', placeholder: tx('Navă, modul, dronă, implant...') })}<div id="reqResults" class="req-results"></div>` })}
    <div id="reqDetail"></div>`;
  const search = reqEl.querySelector<HTMLInputElement>('#reqSearch')!;
  const results = reqEl.querySelector<HTMLElement>('#reqResults')!;
  const detail = reqEl.querySelector<HTMLElement>('#reqDetail')!;
  const planEl = el.querySelector<HTMLElement>('#skillPlan')!;

  function currentPlan(): PlanEntry[] {
    const c = ctx.character;
    return loadPlan(c.id).filter((e) => e.level > (c.skills.get(e.skillId) ?? 0));
  }

  function setPlan(plan: PlanEntry[]) {
    savePlan(ctx.character.id, plan);
    renderPlan();
  }

  const missingBooks = (rows: { skillId: number }[]) => (ctx.character.kind === 'esi' ? [...new Set(rows.map((r) => r.skillId))].filter((id) => !ctx.character.skills.has(id)) : []);

  function levelSelect(r: PlanEntry, i: number) {
    const from = (ctx.character.skills.get(r.skillId) ?? 0) + 1;
    return `<select class="input plain sm" data-plan-level="${i}">${[1, 2, 3, 4, 5].filter((l) => l >= from).map((l) => `<option value="${l}" ${l === r.level ? 'selected' : ''}>${roman(l)}</option>`).join('')}</select>`;
  }

  function renderPlan() {
    const rows = planRows(sde, currentPlan(), ctx.character);
    const books = missingBooks(rows);
    const total = rows.reduce((a, r) => a + r.seconds, 0);
    const sp = rows.reduce((a, r) => a + r.sp, 0);
    const when = (ms: number) => new Date(ms).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    planEl.innerHTML = panel({
      title: tx('Plan de skill-uri'),
      count: rows.length ? `${tx('{n} niveluri', { n: rows.length })} · ${formatDuration(total)} · ${formatInt(sp)} SP` : '',
      body: rows.length
        ? `<table class="table compact plan-table"><thead><tr><th>Skill</th><th class="r">${tx('Timp')}</th><th class="r">${tx('Gata pe')}</th><th></th></tr></thead><tbody>
            ${rows.map((r, i) => `<tr><td><button class="link" data-info="${r.skillId}">${esc(r.name)}</button> ${rows.some((x, j) => j > i && x.skillId === r.skillId) ? `<b>${roman(r.level)}</b>` : levelSelect(r, i)}</td>
              <td class="r num">${formatDuration(r.seconds)}</td><td class="r num dim">${when(r.finishes)}</td>
              <td class="r plan-actions"><button class="icon-btn" data-plan-move="${i}:-1" title="${tx('Sus')}">↑</button><button class="icon-btn" data-plan-move="${i}:1" title="${tx('Jos')}">↓</button><button class="icon-btn" data-plan-remove="${i}" title="${tx('Scoate')}">${icon('close')}</button></td></tr>`).join('')}
          </tbody></table>
          <div class="row-actions"><button class="btn ghost sm" data-plan-copy>${tx('Copiază pentru EVE')}</button>${books.length ? `<button class="btn ghost sm" data-plan-books>${icon('copy')}${tx('Skillbook-uri lipsă ({n})', { n: books.length })}</button>` : ''}<button class="btn ghost sm" data-plan-clear>${tx('Golește')}</button></div>`
        : `<p class="dim small">${tx('Planul e gol. Adaugă skill-uri din lista de cerințe, din grupurile de skill-uri sau din „Skill-uri de îmbunătățire” din Fitting.')}</p>`,
    }) + remapHtml(rows) + '<div id="implPlanner"></div>';
    const box = planEl.querySelector<HTMLElement>('#implPlanner');
    if (box && rows.length) renderImplantPlanner(box, sde, ctx.character, currentPlan());
  }

  const ATTR_LABEL: Record<keyof Attributes, string> = {
    perception: tx('Percepție'), memory: tx('Memorie'), willpower: tx('Voință'), intelligence: tx('Inteligență'), charisma: tx('Carismă'),
  };

  function remapHtml(rows: { skillId: number; sp: number }[]) {
    const c = ctx.character;
    if (c.kind !== 'esi' && c.kind !== 'custom') return '';
    const r = optimalRemap(sde, c, rows);
    if (!r) return '';
    const gain = r.currentSeconds - r.optimalSeconds;
    const same = gain < 60;
    const next = c.remap?.next ? Date.parse(c.remap.next) : NaN;
    const ready = (c.remap?.bonus ?? 0) > 0 || (Number.isFinite(next) && next <= Date.now());
    const status = !c.remap
      ? ''
      : ready
        ? badge((c.remap.bonus ?? 0) > 0 ? tx('Remap-uri bonus disponibile: {n}', { n: c.remap.bonus }) : tx('Remap disponibil acum'), 'ok', true)
        : Number.isFinite(next) ? badge(tx('Următorul remap: {d}', { d: new Date(next).toLocaleDateString(locale) }), '', true) : '';
    return panel({
      title: tx('Remap optim pentru plan'),
      count: same ? tx('atributele sunt deja optime') : tx('−{t}', { t: formatDuration(gain) }),
      body: `<p class="small dim">${same
        ? tx('Cu atributele de acum planul durează {t}. Niciun remap nu-l scurtează.', { t: formatDuration(r.currentSeconds) })
        : tx('Planul durează {now} cu atributele de acum și {best} cu remap-ul de mai jos, cu {gain} mai puțin. Implanturile sunt incluse.', { now: formatDuration(r.currentSeconds), best: formatDuration(r.optimalSeconds), gain: formatDuration(gain) })}</p>
        <table class="table compact remap-table"><thead><tr><th>${tx('Atribut')}</th><th class="r">${tx('Acum')}</th><th class="r">${tx('Optim')}</th><th class="r">Δ</th></tr></thead><tbody>
          ${ATTRIBUTE_KEYS.map((k) => {
            const d = r.optimal[k] - r.current[k];
            return `<tr><td>${ATTR_LABEL[k]}</td><td class="r num">${r.current[k]}</td><td class="r num"><b>${r.optimal[k]}</b></td><td class="r num ${d > 0 ? 'pos' : d < 0 ? 'neg' : 'dim'}">${d > 0 ? '+' : ''}${d || '·'}</td></tr>`;
          }).join('')}
        </tbody></table>
        ${status ? `<div class="row-actions">${status}</div>` : ''}`,
    });
  }

  function skillRows(group: string) {
    const c = ctx.character;
    const editable = c.kind === 'custom';
    return (groups.get(group) ?? []).map((s) => {
      const lvl = c.skills.get(s.id) ?? 0;
      const pips = Array.from({ length: 5 }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      return `<div class="skill-row">
          <button class="link" data-info="${s.id}" title="${esc(s.name)}">${esc(s.name)}</button>
          <span class="dim small">r${skillRank(sde, s.id)}</span>
          ${lvl < 5 ? `<button class="icon-btn plan-add" data-plan-skill="${s.id}" title="${tx('Adaugă nivelul următor în planul de skill-uri')}">+</button>` : '<span class="plan-add"></span>'}
          ${editable
            ? `<select class="input plain sm" data-level="${s.id}">${[0, 1, 2, 3, 4, 5].map((l) => `<option value="${l}" ${l === lvl ? 'selected' : ''}>${roman(l)}</option>`).join('')}</select>`
            : `<span class="skill-pips">${pips}</span>`}
        </div>`;
    }).join('');
  }

  function renderGroups() {
    const c = ctx.character;
    const editable = c.kind === 'custom';
    const trained = skills.filter((s) => (c.skills.get(s.id) ?? 0) > 0).length;
    const sp = c.totalSp ?? skills.reduce((a, s) => a + (c.sp.get(s.id) ?? spForLevel(skillRank(sde, s.id), c.skills.get(s.id) ?? 0)), 0);
    const scroll = side.querySelector('.side-nav')?.scrollTop ?? 0;
    side.innerHTML = `<section class="panel char-skills"><div class="sidebar-head">${windowTitle(tx('Skill-uri'), `${trained}/${skills.length}`)}
        <p class="side-note">${formatInt(sp)} SP${editable ? ` · ${tx('caracter personalizat: poți schimba nivelurile')}` : c.kind === 'esi' ? (c.clone === 'alpha' ? ` · ${tx('Alpha: antrenează la jumătate de viteză')}` : '') : ` · ${tx('caracter teoretic')}`}</p></div>
      <div class="side-nav skill-tree">${groupNames.map((g) => {
        const list = groups.get(g)!;
        const any = list.filter((s) => (c.skills.get(s.id) ?? 0) > 0).length;
        const open = openGroups.has(g);
        return `<div class="tree-group sub skill-group ${open ? 'open' : ''}" style="--depth:0">
            <button class="tree-head" data-group="${esc(g)}">${icon('chevron', 'chev')}<span>${esc(skillGroupLabel(g))}</span><span class="count">${any}/${list.length}</span></button>
            <div class="tree-items"><div class="skill-list">${open ? skillRows(g) : ''}</div></div>
          </div>`;
      }).join('')}</div>
      <div class="sidebar-foot"><button class="btn sm" data-copy-skills>${icon('copy')}${tx('Copiază skill-urile')}</button></div></section>`;
    side.querySelector('.side-nav')!.scrollTop = scroll;
  }

  function skillsText() {
    const c = ctx.character;
    const lines = [`${c.name} · ${formatInt(c.totalSp ?? 0)} SP`];
    for (const g of [...groups.keys()].sort()) {
      const trained = groups.get(g)!.filter((s) => (c.skills.get(s.id) ?? 0) > 0);
      if (!trained.length) continue;
      lines.push('', g);
      for (const s of trained) lines.push(`${s.name} ${roman(c.skills.get(s.id)!)}`);
    }
    return lines.join('\n');
  }

  function toggleGroup(head: HTMLElement) {
    const g = head.dataset.group!;
    const box = head.parentElement!;
    const open = !openGroups.has(g);
    if (open) openGroups.add(g); else openGroups.delete(g);
    saveJson(OPEN_KEY, [...openGroups]);
    box.classList.toggle('open', open);
    const list = box.querySelector<HTMLElement>('.skill-list')!;
    list.innerHTML = open ? skillRows(g) : '';
  }

  function renderResults() {
    const q = fold(search.value.trim());
    if (q.length < 2) { results.innerHTML = ''; return; }
    const hits = searchable.filter((x) => x.l.includes(q)).slice(0, 30);
    results.innerHTML = hits.length
      ? hits.map(({ t }) => `<button class="req-hit ${t.id === selectedItem ? 'selected' : ''}" data-item="${t.id}"><img src="${typeIconUrl(t.id, 32)}" alt="" loading="lazy" /><span>${esc(t.name)}</span><span class="dim small">${esc(t.groupName)}</span></button>`).join('')
      : `<p class="dim small">${tx('Nimic găsit (aici sunt doar itemele de fitting și skill-urile).')}</p>`;
  }

  function renderDetail() {
    if (!selectedItem) {
      detail.innerHTML = panel({ body: emptyState({ title: tx('Alege un item'), text: tx('Caută mai sus un item ca să vezi ce skill-uri îți trebuie și cât durează.'), vy: 'Choose the Form to Master', vyText: 'Search above for an item. The Flow shall reveal which skills must be woven and how long the weaving takes.' }) });
      return;
    }
    const t = sde.type(selectedItem);
    const plan = requirementsFor(sde, [t.id], ctx.character);
    const alpha = alphaRaces(sde, [t.id]);
    const tree = requirementTree(sde, t.id);
    detail.innerHTML = panel({
      title: t.name,
      actions: `<button class="btn ghost sm" data-info="${t.id}">${icon('info')}${tx('Informații')}</button>`,
      body: `<div class="req-summary">
          ${plan.canFly ? badge(tx('Ai tot ce trebuie'), 'ok', true) : badgeHtml(tx('Lipsesc <span class="unit">{n}</span> · {time}', { n: plan.missing.length, time: durationHtml(plan.totalSeconds) }), 'accent', true)}
          ${alpha.length ? badge('Alpha: ' + alpha.join(', '), 'accent') : badge('Omega', 'gold')}
        </div>
        ${tree.length ? requirementTreeHtml(ctx, tree) : `<p class="dim">${tx('Nu cere niciun skill.')}</p>`}
        ${plan.missing.length ? `<table class="table compact"><thead><tr><th>${tx('Ordine de antrenament')}</th><th></th><th class="r">${tx('Timp')}</th></tr></thead><tbody>
          ${plan.missing.map((s) => `<tr class="${s.status}"><td><button class="link" data-info="${s.skillId}">${esc(s.name)}</button></td><td>${roman(s.current)} → ${roman(s.required)}</td><td class="r num">${formatDuration(s.seconds)}</td></tr>`).join('')}
          </tbody></table>
          <div class="row-actions"><button class="btn ghost sm" data-copy-plan>${tx('Copiază planul')}</button><button class="btn ghost sm" data-plan-item="${t.id}">${tx('Adaugă în planul de skill-uri')}</button></div>` : ''}`,
    });
  }

  function selectItem(typeId: number) {
    selectedItem = typeId;
    renderResults();
    renderDetail();
  }

  const onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const at = (sel: string) => t.closest<HTMLElement>(sel);
    if (at('[data-copy-skills]')) { copyText(skillsText(), tx('Skill-uri copiate')); return; }
    const group = at('[data-group]');
    if (group) { toggleGroup(group); return; }
    const info = at('[data-info]');
    if (info) { showItemInfo(ctx, Number(info.dataset.info)); return; }
    const skillInfo = at('[data-skill-info]');
    if (skillInfo) { showItemInfo(ctx, Number(skillInfo.dataset.skillInfo)); return; }
    const item = at('[data-item]');
    if (item) { selectItem(Number(item.dataset.item)); return; }
    const planItem = at('[data-plan-item]');
    if (planItem) { setPlan(addItemToPlan(sde, currentPlan(), ctx.character, Number(planItem.dataset.planItem))); toast(tx('Adăugat în planul de skill-uri')); return; }
    const planSkill = at('[data-plan-skill]');
    if (planSkill) {
      const id = Number(planSkill.dataset.planSkill);
      const plan = currentPlan();
      const next = Math.min(5, Math.max(ctx.character.skills.get(id) ?? 0, ...plan.filter((e) => e.skillId === id).map((e) => e.level)) + 1);
      setPlan(addToPlan(sde, plan, ctx.character, id, next));
      toast(tx('{name} {lvl} în planul de skill-uri', { name: sde.type(id).name, lvl: roman(next) }));
      return;
    }
    const move = at('[data-plan-move]');
    if (move) {
      const [i, d] = move.dataset.planMove!.split(':').map(Number);
      const before = currentPlan();
      const next = movePlan(sde, before, ctx.character, i, d);
      if (next === before) toast(tx('Nu poți muta skill-ul înaintea precondițiilor lui'));
      else setPlan(next);
      return;
    }
    const remove = at('[data-plan-remove]');
    if (remove) {
      const before = currentPlan();
      const next = removeFromPlan(sde, before, ctx.character, Number(remove.dataset.planRemove));
      const dropped = before.length - next.length - 1;
      setPlan(next);
      if (dropped > 0) toast(tx('Am scos și {n} skill-uri care depindeau de el', { n: dropped }));
      return;
    }
    if (at('[data-plan-copy]')) { copyText(planText(planRows(sde, currentPlan(), ctx.character)), tx('Plan copiat (lipește-l în Skill Plans din joc)')); return; }
    if (at('[data-plan-clear]')) { setPlan([]); return; }
    if (at('[data-plan-books]')) { copyText(exportMultibuy(sde, new Map(missingBooks(planRows(sde, currentPlan(), ctx.character)).map((id) => [id, 1]))), tx('Lista Multibuy copiată')); return; }
    if (at('[data-copy-plan]') && selectedItem) {
      copyText(skillPlanText(requirementsFor(sde, [selectedItem], ctx.character).missing), tx('Plan copiat (lipește-l în Skill Plans din joc)'));
    }
  };

  el.addEventListener('click', onClick);
  side.addEventListener('click', onClick);
  reqEl.addEventListener('click', onClick);

  const onLevel = (e: Event) => {
    const target = e.target as HTMLSelectElement;
    if (target.dataset.planLevel) {
      const before = currentPlan();
      const i = Number(target.dataset.planLevel);
      const next = setPlanLevel(sde, before, ctx.character, i, Number(target.value));
      const dropped = before.filter((x) => x.skillId !== before[i].skillId).length - next.filter((x) => x.skillId !== before[i].skillId).length;
      setPlan(next);
      if (dropped > 0) toast(tx('Am scos și {n} skill-uri care depindeau de el', { n: dropped }));
      return;
    }
    if (!target.dataset.level) return;
    const stored = loadStoredCharacters().find((c) => c.id === ctx.character.id);
    if (!stored) return;
    const skillId = Number(target.dataset.level);
    const level = Number(target.value);
    const before = stored.skills[skillId]?.sp ?? 0;
    const after = level > 0 ? spForLevel(skillRank(sde, skillId), level) : 0;
    if (level > 0) stored.skills[skillId] = { level, sp: after };
    else delete stored.skills[skillId];
    if (stored.totalSp != null) stored.totalSp = Math.max(0, stored.totalSp + after - before);
    upsertStoredCharacter(stored);
    ctx.reloadCharacters();
    toast(`${sde.types.get(skillId)?.name} → ${roman(level)}`);
  };
  el.addEventListener('change', onLevel);
  side.addEventListener('change', onLevel);

  search.addEventListener('input', renderResults);
  ctx.onCharacterChange(() => { renderGroups(); renderDetail(); renderPlan(); });
  window.addEventListener('eve-plan-changed', renderPlan);
  renderPlan();
  renderGroups();
  renderDetail();

  return {
    selectItem(name: string, typeId: number | null) {
      const t = typeId ? sde.types.get(typeId) : sde.findType(name);
      if (!t) { toast(tx('„{name}” nu e în datele de fitting', { name })); return; }
      selectItem(t.id);
    },
  };
}
