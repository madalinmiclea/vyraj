const HOME = 'https://vyraj.pages.dev';
const OLD = 'https://madalinmiclea.github.io/vyraj-move.html';
const FLAG = 'vyraj:moved';
const KEY = '#vyraj-move=';

function hasData(): boolean {
  for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith('eve-')) return true;
  return false;
}

async function apply(raw: string) {
  try {
    const bin = Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const text = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const { d, h } = JSON.parse(text) as { d: Record<string, string>; h?: string };
    for (const [k, v] of Object.entries(d)) {
      if (!k.startsWith('eve-') || typeof v !== 'string') continue;
      try { localStorage.setItem(k, v); } catch { continue; }
    }
    history.replaceState(null, '', location.pathname + location.search + (typeof h === 'string' && h.startsWith('#') ? h : ''));
    location.reload();
  } catch {
    return;
  }
}

function run() {
  try {
    if (location.origin !== HOME) return;
    const hash = location.hash;
    if (hash.startsWith(KEY)) {
      history.replaceState(null, '', location.pathname + location.search);
      const fresh = localStorage.getItem(FLAG) !== 'done';
      localStorage.setItem(FLAG, 'done');
      if (fresh) void apply(hash.slice(KEY.length));
    } else if (!localStorage.getItem(FLAG) && !hasData()) {
      localStorage.setItem(FLAG, 'pending');
      location.replace(`${OLD}?to=${encodeURIComponent(location.pathname + location.search + hash)}`);
    }
  } catch {
    return;
  }
}

run();
