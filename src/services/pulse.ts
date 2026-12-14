import { lang } from '../i18n';
import { isDemo } from '../storage';
import { loadStoredCharacters } from '../character/characters';

export const PULSE_URL = 'https://vyraj-pulse.vyraj.workers.dev';
export const ADMIN_KEY = 'vyraj:admin';

let page = '';
let since = 0;
let ref = '';
try { const r = document.referrer ? new URL(document.referrer).hostname : ''; ref = r && r !== location.hostname ? r : ''; } catch { ref = ''; }

function send(body: Record<string, unknown>) {
  if (import.meta.env.DEV || localStorage.getItem(ADMIN_KEY)) return;
  const logged = !isDemo() && loadStoredCharacters().some((c) => c.kind === 'esi');
  const data = JSON.stringify({ ...body, l: lang, d: matchMedia('(pointer: coarse)').matches ? 'm' : 'd', g: logged ? 1 : 0 });
  try { navigator.sendBeacon(`${PULSE_URL}/p`, new Blob([data], { type: 'text/plain' })); } catch { return; }
}

function leave() {
  if (page && since) send({ e: 't', n: page, ms: Date.now() - since });
  since = 0;
}

export function pageView(id: string) {
  if (id === page && since) return;
  leave();
  page = id;
  since = Date.now();
  send({ e: 'v', n: id, r: ref });
  ref = '';
}

export function action(name: string) {
  send({ e: 'a', n: name });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') leave();
  else if (page) since = Date.now();
});
