import { loadJson, saveJson, removeKey } from '../storage';
import type { StoredCharacter } from './characters';

export interface SkillHistoryEntry {
  skillId: number;
  level: number;
  at: string;
}

const KEY = (id: number) => `eve-fit:skill-history:${id}`;

export const loadSkillHistory = (id: number) => loadJson<SkillHistoryEntry[]>(KEY(id), []);

export const forgetSkillHistory = (id: number) => removeKey(KEY(id));

export function recordSkillHistory(prev: StoredCharacter | undefined, next: StoredCharacter) {
  if (next.kind !== 'esi' || !next.characterId || !prev || prev.updated === next.updated) return;
  const list = loadSkillHistory(next.characterId);
  const seen = new Set(list.map((h) => `${h.skillId}:${h.level}`));
  const finish = new Map<string, string>();
  for (const q of [...prev.queue, ...next.queue]) if (q.finish && Date.parse(q.finish) <= Date.now()) finish.set(`${q.skillId}:${q.level}`, q.finish);
  const at = next.updated ?? new Date().toISOString();
  let added = false;
  for (const [id, s] of Object.entries(next.skills)) {
    for (let l = (prev.skills[id]?.level ?? 0) + 1; l <= s.level; l++) {
      const k = `${id}:${l}`;
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ skillId: Number(id), level: l, at: finish.get(k) ?? at });
      added = true;
    }
  }
  if (!added) return;
  list.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  saveJson(KEY(next.characterId), list);
}
