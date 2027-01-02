// Generates sky-blue SVG cards (stats, top-langs, repo pins) into assets/
// for dark and light GitHub themes; dark keeps the original names, light gets -light.svg.
// Usage: node scripts/update-stats.mjs
// Uses GITHUB_TOKEN if set, otherwise tries Git Credential Manager.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'assets');

// ---------- palettes ----------
const THEMES = {
  dark: {
    suffix: '',
    colors: {
      bg: '#0D1B2A', border: '#1E3A5F', title: '#7DD3FC', accent: '#38BDF8',
      text: '#C9DCEB', muted: '#7FA8C9', num: '#E8F4FD', star: '#E3B341', barBg: '#16324F',
    },
    status: {
      'в разработке': { fg: '#38BDF8', bg: '#10314A' },
      'готово': { fg: '#57D394', bg: '#12352B' },
      'онлайн': { fg: '#7DD3FC', bg: '#10314A' },
    },
  },
  light: {
    suffix: '-light',
    colors: {
      bg: '#F4FAFF', border: '#CFE7F7', title: '#0369A1', accent: '#0284C7',
      text: '#1E3A52', muted: '#587A94', num: '#0B2239', star: '#B45309', barBg: '#DCEFFC',
    },
    status: {
      'в разработке': { fg: '#0369A1', bg: '#E0F2FE' },
      'готово': { fg: '#047857', bg: '#D1FAE5' },
      'онлайн': { fg: '#0369A1', bg: '#E0F2FE' },
    },
  },
};
const LANG_COLORS = {
  JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572a5',
  Java: '#b07219', HTML: '#e34c26', CSS: '#663399', Shell: '#89e051',
  Rust: '#dea584', Go: '#00ADD8', Kotlin: '#A97BFF', C: '#555555', 'C++': '#f34b7d',
};
const FONT = 'Segoe UI, Verdana, sans-serif';

// curated descriptions and statuses for pin cards (Russian, profile voice)
const PINS = [
  { repo: 'Nami-browser', title: 'Nami Browser', desc: 'Лёгкий браузер для Windows с Nami AI и Discord RPC', status: 'в разработке' },
  { repo: 'PupsVisuals', desc: 'Liquid Glass HUD, GLSL-небо и оптимизация FPS', status: 'готово' },
  { repo: 'VK-Wave', desc: 'Клиент VK Music на Electron с Discord RPC', status: 'готово' },
  { repo: 'sweetgram-fork', desc: 'Форк Telegram в розовом стиле и с авторскими фичами', status: 'готово' },
  { repo: 'nscan', desc: 'Простой сетевой сканер в духе nmap', status: 'готово' },
  { repo: 'arsenalsmp', desc: 'Сайт Minecraft-сервера ArsenalSMP', status: 'онлайн' },
];

// ---------- helpers ----------
let token = process.env.GITHUB_TOKEN || '';
if (!token) {
  try {
    const cred = execFileSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const line = cred.split(/\r?\n/).find((l) => l.startsWith('password='));
    if (line) token = line.slice('password='.length);
  } catch { /* public API still works without token */ }
}
const githubHeaders = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'mitherly-profile-stats',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};
const apiResponse = (path) => fetch(`https://api.github.com${path}`, { headers: githubHeaders });
const api = async (path) => {
  const res = await apiResponse(path);
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${path}`);
  return res.json();
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const wrap = (text, max) => {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > max) { lines.push(line.trim()); line = w; }
    else line += ' ' + w;
  }
  if (line.trim()) lines.push(line.trim());
  return lines.slice(0, 2); // pins show max 2 lines
};
const save = (name, svg) => { writeFileSync(join(OUT, name), svg); console.log('  +', name); };
const fmtDateRu = (iso) => new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Moscow',
}).format(new Date(iso)).replace(/\s*г\.$/, '');
const fmtDateRuLong = (date) => new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow',
}).format(date).replace(/\s*г\.$/, '');
const truncate = (s, max) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

// ---------- data ----------
console.log('fetching github data...');
const user = await api('/users/mitherly');
const repos = await api(`/users/${user.login}/repos?per_page=100`);

let stars = 0;
for (const r of repos) stars += r.stargazers_count;

let commits = 0;
for (const r of repos) {
  const res = await apiResponse(`/repos/${user.login}/${r.name}/commits?per_page=1&author=${user.login}`);
  if (!res.ok) continue;
  const link = res.headers.get('link') || '';
  const m = link.match(/[?&]page=(\d+)>; rel="last"/);
  commits += m ? +m[1] : 1;
}

// top languages by bytes across own repos (forks + profile repo excluded;
// the huge sweetgram Telegram fork is excluded so stats reflect original code)
const LANG_EXCLUDE = new Set(['sweetgram-fork']);
const langBytes = {};
for (const r of repos) {
  if (r.fork || r.name === user.login || LANG_EXCLUDE.has(r.name)) continue;
  try {
    const langs = await api(`/repos/${user.login}/${r.name}/languages`);
    for (const [k, v] of Object.entries(langs)) langBytes[k] = (langBytes[k] || 0) + v;
  } catch { /* repo without languages */ }
}
const totalBytes = Object.values(langBytes).reduce((a, b) => a + b, 0);
const topLangs = Object.entries(langBytes)
  .sort((a, b) => b[1] - a[1]).slice(0, 6)
  .map(([name, bytes]) => ({
    name,
    pct: +((bytes / totalBytes) * 100).toFixed(1),
    color: LANG_COLORS[name] || '#8b949e',
  }));

console.log(`commits=${commits} stars=${stars} repos=${repos.length} langs=${topLangs.length}`);

// ---------- live metadata for pin cards and "now" block ----------
const pinMeta = {};
for (const pin of PINS) {
  const r = repos.find((x) => x.name === pin.repo);
  if (!r) { console.log('  ! repo not found:', pin.repo); continue; }
  let release = null;
  const relRes = await apiResponse(`/repos/${user.login}/${pin.repo}/releases/latest`);
  if (relRes.ok) {
    const rel = await relRes.json();
    release = rel.tag_name || null;
  }
  pinMeta[pin.repo] = { repo: r, release };
}

const nowRepo = repos
  .filter((r) => !r.fork && r.name !== user.login)
  .sort((a, b) => new Date(b.pushed_at) - new Date(a.pushed_at))[0];
let nowCommit = null;
if (nowRepo) {
  const commitsRes = await apiResponse(`/repos/${user.login}/${nowRepo.name}/commits?per_page=1`);
  if (commitsRes.ok) {
    const list = await commitsRes.json();
    if (list[0]) {
      nowCommit = {
        message: list[0].commit.message.split('\n')[0],
        date: list[0].commit.committer.date,
      };
    }
  }
}
console.log(`now=${nowRepo ? nowRepo.name : '-'} release=${nowRepo && pinMeta[nowRepo.name] ? pinMeta[nowRepo.name].release : '-'}`);

mkdirSync(OUT, { recursive: true });

const statsItems = [
  { label: 'ВСЕГО КОММИТОВ', value: `${commits}+` },
  { label: 'ЗВЁЗДЫ', value: String(stars) },
  { label: 'ПУБЛИЧНЫЕ РЕПО', value: String(repos.length) },
  { label: 'ПОДПИСЧИКИ', value: String(user.followers) },
];

// ---------- render both themes ----------
for (const theme of Object.values(THEMES)) {
  const C = theme.colors;
  const suffix = theme.suffix;
  const STATUS_STYLES = theme.status;

  // header banner (wave)
  {
    const w = 850, h = 150;
    save(`header${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#0EA5E9"/>
      <stop offset="0.55" stop-color="#38BDF8"/>
      <stop offset="1" stop-color="#7DD3FC"/>
    </linearGradient>
  </defs>
  <path d="M0 82 C 140 118, 320 120, 470 90 S 740 40, 850 66 L850 150 L0 150 Z" fill="url(#sky)" opacity="0.3"/>
  <path d="M0 104 C 170 140, 350 140, 520 110 S 770 70, 850 92 L850 150 L0 150 Z" fill="url(#sky)"/>
  <g font-family="${FONT}">
    <text x="425" y="62" text-anchor="middle" font-size="50" font-weight="700" fill="${C.num}" opacity="0">
      mitherly
      <animate attributeName="opacity" from="0" to="1" dur="1.2s" fill="freeze"/>
    </text>
    <text x="425" y="86" text-anchor="middle" font-size="13" letter-spacing="3" fill="#0D1B2A" opacity="0">
      САМОУЧКА · OPEN-SOURCE
      <animate attributeName="opacity" from="0" to="1" dur="1.2s" begin="0.6s" fill="freeze"/>
    </text>
  </g>
</svg>`);
  }

  // animated equalizer
  {
    const w = 640, h = 90, baseline = 78, barW = 10, gap = 14;
    const bars = [];
    const barsCount = Math.floor((w - gap) / (barW + gap));
    for (let i = 0; i < barsCount; i++) {
      const x = gap + i * (barW + gap) + barW / 2;
      const dur = (0.7 + ((i * 7) % 5) * 0.13).toFixed(2);
      const begin = ((i * 11) % 9 * 0.08).toFixed(2);
      const hMax = 30 + ((i * 13) % 6) * 5;
      bars.push(`  <g transform="translate(${x} ${baseline})">
    <rect x="${-barW / 2}" y="${-hMax}" width="${barW}" height="${hMax}" rx="4" fill="url(#eq)"/>
    <animateTransform attributeName="transform" type="scale" additive="sum"
      values="1 0.25;1 1;1 0.45;1 0.9;1 0.3;1 1;1 0.25" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/>
  </g>`);
    }
    save(`equalizer${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="eq" x1="0" y1="0" x2="${w}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#0EA5E9"/>
      <stop offset="0.5" stop-color="#38BDF8"/>
      <stop offset="1" stop-color="#7DD3FC"/>
    </linearGradient>
  </defs>
  <rect x="0" y="${baseline + 6}" width="${w}" height="3" rx="1.5" fill="${C.border}"/>
${bars.join('\n')}
</svg>`);
  }

  // footer wave (mirror of header)
  {
    const w = 850, h = 110;
    save(`footer${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="skyt" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#0EA5E9"/>
      <stop offset="0.55" stop-color="#38BDF8"/>
      <stop offset="1" stop-color="#7DD3FC"/>
    </linearGradient>
  </defs>
  <path d="M0 0 L850 0 L850 44 C 710 82, 530 84, 380 54 S 140 22, 0 48 Z" fill="url(#skyt)" opacity="0.3"/>
  <path d="M0 0 L850 0 L850 22 C 680 60, 500 62, 330 32 S 150 2, 0 26 Z" fill="url(#skyt)"/>
</svg>`);
  }

  // "now" block
  if (nowRepo) {
    const nowPin = PINS.find((p) => p.repo === nowRepo.name);
    const nowTitle = nowPin?.title || nowRepo.name;
    const nowDesc = nowPin?.desc || nowRepo.description || '';
    const nowRelease = pinMeta[nowRepo.name]?.release;
    const nowDate = fmtDateRuLong(new Date());
    const releaseLine = nowRelease ? `последний релиз ${nowRelease}` : 'релиза пока нет';
    const commitLine = nowCommit
      ? `последний коммит: ${truncate(nowCommit.message, 56)}`
      : 'последний коммит: —';
    save(`now${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="850" height="148" viewBox="0 0 850 148">
  <defs>
    <linearGradient id="nowAccent" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7DD3FC"/>
      <stop offset="1" stop-color="#0EA5E9"/>
    </linearGradient>
  </defs>
  <rect width="850" height="148" rx="16" fill="${C.bg}" stroke="${C.border}" />
  <rect x="18" y="22" width="4" height="104" rx="2" fill="url(#nowAccent)" />
  <circle cx="44" cy="38" r="4.5" fill="${C.accent}">
    <animate attributeName="opacity" values="1;0.25;1" dur="2s" repeatCount="indefinite"/>
  </circle>
  <text x="58" y="42" font-family="${FONT}" font-size="10" letter-spacing="2" fill="${C.muted}">СЕЙЧАС · ${esc(nowDate)}</text>
  <text x="36" y="82" font-family="${FONT}" font-size="28" font-weight="700" fill="${C.num}">${esc(nowTitle)}</text>
  <text x="36" y="107" font-family="${FONT}" font-size="13" fill="${C.text}">${esc(truncate(nowDesc, 78))}</text>
  <text x="36" y="131" font-family="${FONT}" font-size="11" fill="${C.muted}">${esc(releaseLine)}  ·  ${esc(commitLine)}</text>
</svg>`);
  }

  // stats card (2x2)
  {
    const cols = [30, 235], rows = [86, 140];
    const items = statsItems.map((it, i) => `
    <text x="${cols[i % 2]}" y="${rows[Math.floor(i / 2)]}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.num}">${esc(it.value)}</text>
    <rect x="${cols[i % 2]}" y="${rows[Math.floor(i / 2)] + 8}" width="26" height="3" rx="1.5" fill="${C.accent}" />
    <text x="${cols[i % 2]}" y="${rows[Math.floor(i / 2)] + 26}" font-family="${FONT}" font-size="10" letter-spacing="1" fill="${C.muted}">${it.label}</text>`).join('');
    save(`stats${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="176" viewBox="0 0 420 176">
  <rect width="420" height="176" rx="14" fill="${C.bg}" stroke="${C.border}" />
  <text x="24" y="38" font-family="${FONT}" font-size="15" font-weight="600" fill="${C.title}">статистика GitHub · ${esc(user.login)}</text>${items}
</svg>`);
  }

  // top languages card
  {
    const rowH = 38, top = 66, w = 420, h = top + topLangs.length * rowH + 16;
    const rows = topLangs.map((l, i) => {
      const y = top + i * rowH;
      return `
    <text x="24" y="${y}" font-family="${FONT}" font-size="12" fill="${C.text}">${esc(l.name)}</text>
    <text x="396" y="${y}" text-anchor="end" font-family="${FONT}" font-size="12" fill="${C.muted}">${l.pct}%</text>
    <rect x="24" y="${y + 7}" width="372" height="8" rx="4" fill="${C.barBg}" />
    <rect x="24" y="${y + 7}" width="${Math.max(4, 372 * l.pct / 100)}" height="8" rx="4" fill="${l.color}" />`;
    }).join('');
    save(`top-langs${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" rx="14" fill="${C.bg}" stroke="${C.border}" />
  <text x="24" y="38" font-family="${FONT}" font-size="15" font-weight="600" fill="${C.title}">топ языков</text>${rows}
</svg>`);
  }

  // pin cards (live status, release and updated date)
  for (const pin of PINS) {
    const meta = pinMeta[pin.repo];
    if (!meta) continue;
    const { repo: r, release } = meta;
    const lang = r.language || 'Code';
    const color = LANG_COLORS[lang] || '#8b949e';
    const lines = wrap(pin.desc, 47);
    const descStart = lines.length > 1 ? 54 : 62;
    const descSvg = lines.map((l, i) =>
      `<text x="20" y="${descStart + i * 17}" font-family="${FONT}" font-size="12" fill="${C.text}">${esc(l)}</text>`).join('');
    const st = STATUS_STYLES[pin.status] || STATUS_STYLES['готово'];
    const pillW = Math.max(62, Math.round(pin.status.length * 5.9 + 18));
    const pillX = 336 - pillW;
    const updated = r.pushed_at ? fmtDateRu(r.pushed_at) : '—';
    const version = release || 'без релиза';
    save(`pin-${pin.repo}${suffix}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="356" height="140" viewBox="0 0 356 140">
  <rect width="356" height="140" rx="14" fill="${C.bg}" stroke="${C.border}" />
  <text x="20" y="30" font-family="${FONT}" font-size="15" font-weight="600" fill="${C.title}">${esc(pin.repo)}</text>
  <rect x="${pillX}" y="14" width="${pillW}" height="20" rx="10" fill="${st.bg}" stroke="${st.fg}" stroke-opacity="0.45" />
  <text x="${pillX + pillW / 2}" y="28" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="600" fill="${st.fg}">${esc(pin.status)}</text>
  ${descSvg}
  <line x1="20" y1="88" x2="336" y2="88" stroke="${C.border}" stroke-width="1" />
  <circle cx="25" cy="106" r="5" fill="${color}" />
  <text x="36" y="110" font-family="${FONT}" font-size="11" fill="${C.muted}">${esc(lang)}</text>
  <text x="336" y="110" text-anchor="end" font-family="${FONT}" font-size="12" fill="${C.star}">★ ${r.stargazers_count}</text>
  <text x="20" y="128" font-family="${FONT}" font-size="11" fill="${C.muted}">обновлён ${esc(updated)}</text>
  <text x="336" y="128" text-anchor="end" font-family="${FONT}" font-size="11" font-weight="600" fill="${release ? C.accent : C.muted}">${esc(version)}</text>
</svg>`);
  }
}

console.log('done.');
