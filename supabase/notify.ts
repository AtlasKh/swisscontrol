// ============================================================
// SwissControl: уведомления о графике, запросы на смены (в т.ч. пачкой дней), файлы программ в Telegram,
// вход с компьютера через Telegram Login Widget или по PIN-коду, привязка входа в базу к Telegram (версия 1.27)
// Supabase → Edge Functions → Deploy a new function → Via Editor.
// Имя функции: notify. Вставьте ВЕСЬ этот текст вместо примера и нажмите Deploy.
// Нужен секрет TELEGRAM_BOT_TOKEN (Edge Functions → Secrets).
// В настройках функции выключите «Verify JWT» (Enforce JWT verification).
// ============================================================

const OWNER_ID = 381731875;                         // владелец (админ)
const EDIT_ROLES = ['setter'];                      // кто ещё может менять график
const FILE_ROLES = ['setter', 'operator', 'qc', 'manager'];   // кто может получать файлы программ (себе в чат)
const APP_URL_DEFAULT = 'https://atlaskh.github.io/swisscontrol/?open=schedule';   // сразу на вкладку «График»
const MAX_AGE_SEC = 7 * 24 * 3600;                  // подпись Telegram действует не дольше недели
const LOGIN_MAX_AGE_SEC = 30 * 24 * 3600;           // вход в браузере (Login Widget) — 30 дней
const PIN_RE = /^\d{4,8}$/, PIN_TRIES = 5, PIN_LOCK_MIN = 15;   // PIN 4–8 цифр; после 5 ошибок — пауза 15 минут
const SESSION_SEC = 30 * 24 * 3600;                 // вход по PIN держится 30 дней
const DAY_START = 6, NIGHT_START = 18;

const env = (k: string): string => ((globalThis as any).Deno ? (globalThis as any).Deno.env.get(k) : (globalThis as any).process.env[k]) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const SAFE_ID = /^[A-Za-z0-9_-]+$/, ISO = /^\d{4}-\d{2}-\d{2}$/, SHIFTS = ['', 'd', 'n'];

// ---------- проверка подписи Telegram (initData) ----------
const enc = new TextEncoder();
async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
async function checkInitData(initData: string, botToken: string) {
  const p = new URLSearchParams(initData || '');
  const hash = p.get('hash');
  if (!hash) throw new Error('нет подписи Telegram — откройте приложение через бота');
  const pairs: string[] = [];
  p.forEach((v, k) => { if (k !== 'hash') pairs.push(k + '=' + v); });
  pairs.sort();
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const calc = hex(await hmac(secret, pairs.join('\n')));
  if (calc !== hash) throw new Error('подпись Telegram не сходится');
  const age = Date.now() / 1000 - Number(p.get('auth_date') || 0);
  if (!(age < MAX_AGE_SEC)) throw new Error('подпись Telegram устарела — закройте и снова откройте приложение');
  const user = JSON.parse(p.get('user') || 'null');
  if (!user || !user.id) throw new Error('в подписи нет пользователя');
  return user as { id: number; first_name?: string };
}

// ---------- вход с компьютера: Telegram Login Widget ----------
// Ключ — SHA-256 от токена бота, строка — все поля, кроме hash, по алфавиту «ключ=значение» через перевод строки.
async function checkLogin(login: any, botToken: string) {
  if (!login || typeof login !== 'object' || !login.hash || !login.id) throw new Error('нет подписи входа Telegram — войдите заново');
  const pairs = Object.keys(login).filter(k => k !== 'hash' && login[k] !== undefined && login[k] !== null && login[k] !== '').sort().map(k => k + '=' + login[k]);
  const secret = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(botToken)));
  if (hex(await hmac(secret, pairs.join('\n'))) !== String(login.hash)) throw new Error('подпись входа Telegram не сходится — войдите заново');
  const age = Date.now() / 1000 - Number(login.auth_date || 0);
  if (!(age < LOGIN_MAX_AGE_SEC)) throw new Error('вход через Telegram устарел — войдите заново');
  return { id: Number(login.id), first_name: login.first_name, last_name: login.last_name, username: login.username };
}
let BOT_NAME = '';
async function botName(token: string) {
  if (BOT_NAME) return BOT_NAME;
  const r = await fetch('https://api.telegram.org/bot' + token + '/getMe');
  const j = await r.json().catch(() => ({}));
  if (j && j.ok && j.result && j.result.username) BOT_NAME = j.result.username;
  return BOT_NAME;
}

// ---------- база ----------
// серверный ключ: новый (SUPABASE_SECRET_KEYS) или старый (SUPABASE_SERVICE_ROLE_KEY); оба Supabase задаёт сам.
// Публичный ключ здесь не годится: после защиты базы он ничего не видит.
function secretKey() {
  try { const k = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'); if (k && k.default) return String(k.default); } catch (_) { /* старый формат */ }
  const k = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!k) throw new Error('у функции нет серверного ключа Supabase');
  return k;
}
const base = () => env('SUPABASE_URL').replace(/\/+$/, '');
function srvHeaders(): Record<string, string> {
  const key = secretKey();
  const h: Record<string, string> = { apikey: key };
  if (key.startsWith('eyJ')) h.Authorization = 'Bearer ' + key;
  return h;
}
async function db(path: string) {
  let h: Record<string, string>;
  try { h = srvHeaders(); } catch (e) {                // нет серверного ключа — как раньше, публичным (работает до setup10.sql)
    const k = env('SUPABASE_ANON_KEY'); if (!k) throw e;
    h = { apikey: k }; if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
  }
  const r = await fetch(base() + '/rest/v1/' + path, { headers: h });
  if (!r.ok) throw new Error('база: ' + r.status + ' ' + (await r.text()).slice(0, 150));
  return await r.json();
}

async function dbWrite(method: string, path: string, body?: unknown) {
  const r = await fetch(base() + '/rest/v1/' + path, { method, headers: { ...srvHeaders(), 'Content-Type': 'application/json', Prefer: 'return=minimal,resolution=merge-duplicates' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error('база: ' + r.status + ' ' + (await r.text()).slice(0, 150));
}

// ---------- вход по PIN-коду (PIN задаёт админ; хранится только отпечаток HMAC в закрытой таблице user_pins) ----------
const pinHash = async (id: string, pin: string, token: string) => hex(await hmac(enc.encode(token), 'pin|' + id + '|' + pin));
const sessSig = async (id: string, exp: number, ph: string, token: string) => hex(await hmac(enc.encode(token), 'sess|' + id + '|' + exp + '|' + ph));
async function account(id: string) {
  if (Number(id) === OWNER_ID) { const u = await db('users?select=name&id=eq.' + encodeURIComponent(id)); return { ok: true, name: (u[0] && u[0].name) || 'Админ' }; }
  const u = await db('users?select=name,role&id=eq.' + encodeURIComponent(id));
  return { ok: !!u.length && !['pending', 'blocked'].includes(u[0].role), name: u.length ? u[0].name : '' };
}
async function pinLogin(body: any, token: string): Promise<Response> {
  const id = String(body.id || ''), pin = String(body.pin || '');
  if (!SAFE_ID.test(id) || !PIN_RE.test(pin)) return json({ error: 'неверный PIN' }, 401);
  const row = (await db('user_pins?select=*&id=eq.' + encodeURIComponent(id)))[0];
  if (!row) return json({ error: 'неверный PIN' }, 401);
  const now = Date.now();
  if (row.locked_until && new Date(row.locked_until).getTime() > now)
    return json({ error: 'слишком много ошибок — попробуйте через ' + Math.ceil((new Date(row.locked_until).getTime() - now) / 60000) + ' мин' }, 429);
  const ph = await pinHash(id, pin, token);
  if (ph !== row.pin_hash) {
    const fails = (row.fails || 0) + 1, lock = fails >= PIN_TRIES;
    await dbWrite('PATCH', 'user_pins?id=eq.' + encodeURIComponent(id), { fails: lock ? 0 : fails, locked_until: lock ? new Date(now + PIN_LOCK_MIN * 60000).toISOString() : null });
    return json({ error: lock ? 'неверный PIN — вход закрыт на ' + PIN_LOCK_MIN + ' минут' : 'неверный PIN (осталось попыток: ' + (PIN_TRIES - fails) + ')' }, 401);
  }
  const acc = await account(id);
  if (!acc.ok) return json({ error: 'нет доступа — обратитесь к админу' }, 403);
  if (row.fails || row.locked_until) await dbWrite('PATCH', 'user_pins?id=eq.' + encodeURIComponent(id), { fails: 0, locked_until: null });
  const exp = Math.floor(now / 1000) + SESSION_SEC;
  return json({ session: { id, exp, sig: await sessSig(id, exp, ph, token) }, name: acc.name });
}
async function checkSession(sess: any, token: string) {
  const id = String((sess && sess.id) || ''), exp = Number(sess && sess.exp);
  if (!SAFE_ID.test(id) || !(exp > Date.now() / 1000)) throw new Error('вход по PIN устарел — войдите заново');
  const row = (await db('user_pins?select=pin_hash&id=eq.' + encodeURIComponent(id)))[0];
  if (!row || (await sessSig(id, exp, row.pin_hash, token)) !== String(sess.sig)) throw new Error('PIN изменён или сброшен — войдите заново');
  const acc = await account(id);
  if (!acc.ok) throw new Error('нет доступа — обратитесь к админу');
  return { id: Number(id), first_name: acc.name };
}
async function pinAdmin(user: { id: number }, body: any, token: string): Promise<Response> {
  if (Number(user.id) !== OWNER_ID) return json({ error: 'PIN-коды задаёт только админ' }, 403);
  if (body.action === 'pin_list') return json({ pins: await db('user_pins?select=id,updated_at,locked_until') });
  const id = String(body.target || '');
  if (!SAFE_ID.test(id)) return json({ error: 'неверный пользователь' }, 400);
  if (body.pin == null || body.pin === '') { await dbWrite('DELETE', 'user_pins?id=eq.' + encodeURIComponent(id)); return json({ ok: true, removed: true }); }
  const pin = String(body.pin);
  if (!PIN_RE.test(pin)) return json({ error: 'PIN — от 4 до 8 цифр' }, 400);
  await dbWrite('POST', 'user_pins?on_conflict=id', { id, pin_hash: await pinHash(id, pin, token), fails: 0, locked_until: null, updated_at: new Date().toISOString() });
  return json({ ok: true });
}

// ---------- текст сообщения ----------
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const hh = (h: number) => String(h).padStart(2, '0') + ':00';
function shiftText(s: string, bold: boolean) {
  const b = (t: string) => (bold ? '<b>' + t + '</b>' : t);
  if (s === 'd') return '☀️ ' + b('день') + (bold ? ' ' + hh(DAY_START) + '–' + hh(NIGHT_START) : '');
  if (s === 'n') return '🌙 ' + b('ночь') + (bold ? ' ' + hh(NIGHT_START) + '–' + hh(DAY_START) : '');
  return '🏠 ' + b('выходной');
}
function dayText(iso: string) {
  const [y, m, d] = iso.split('-');
  return d + '.' + m + ' (' + WD[new Date(Date.UTC(+y, +m - 1, +d)).getUTCDay()] + ')';
}
export function buildMessage(list: { day: string; from: string; to: string }[]) {
  const rows = list.slice().sort((a, b) => (a.day < b.day ? -1 : 1))
    .map(c => '• ' + dayText(c.day) + ' — ' + shiftText(c.to, true) + ' <i>(было: ' + shiftText(c.from, false).replace(/^\S+ /, '') + ')</i>');
  return '📅 <b>Изменения в вашем графике</b>\n\n' + rows.join('\n') + '\n\nВесь график — в приложении SwissControl.';
}

async function tgSend(token: string, chatId: number, text: string, appUrl: string, btn = '📅 Открыть график') {
  const call = async (markup: unknown) => {
    const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(markup ? { reply_markup: markup } : {}) })
    });
    return await r.json().catch(() => ({ ok: false, description: 'HTTP ' + r.status }));
  };
  let res = appUrl ? await call({ inline_keyboard: [[{ text: btn, web_app: { url: appUrl } }]] }) : await call(null);
  if (!res.ok && appUrl && /button|web_app|BUTTON/i.test(res.description || '')) res = await call(null);   // кнопка не прошла — шлём без неё
  return res;
}

// ---------- запрос «нужны люди на смену» ----------
const REQ_ID = /^[A-Za-z0-9_-]{1,40}$/;
const esc = (t: string) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function canEdit(user: { id: number }) {
  if (Number(user.id) === OWNER_ID) return true;
  const u = await db('users?select=role&id=eq.' + encodeURIComponent(String(user.id)));
  return !!u.length && EDIT_ROLES.includes(u[0].role);
}
// список id запроса: один день (req_id) или пачка дней (req_ids)
function reqIds(body: any): string[] | null {
  const ids = Array.isArray(body.req_ids) ? body.req_ids.map(String) : [String(body.req_id || '')];
  if (!ids.length || ids.length > 62 || !ids.every((x: string) => REQ_ID.test(x))) return null;
  return [...new Set(ids)] as string[];
}
// даты пачкой: «с 23.11 (пн) по 30.11 (пн)», если подряд, иначе «23.11 (пн), 25.11 (ср)»
function daysText(days: string[]) {
  const d = [...new Set(days)].sort();
  if (d.length === 1) return dayText(d[0]);
  const t = (x: string) => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10));
  const row = d.every((x, i) => i === 0 || t(x) - t(d[i - 1]) === 86400000);
  return row ? 'с ' + dayText(d[0]) + ' по ' + dayText(d[d.length - 1]) : d.map(dayText).join(', ');
}
const short = (iso: string) => iso.slice(8, 10) + '.' + iso.slice(5, 7);
const smen = (n: number) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'смена' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'смены' : 'смен');
// рассылка всем привязанным сотрудникам (remind — только тем, кто ответил ещё не на все дни)
async function sendRequest(user: { id: number }, body: any, token: string): Promise<Response> {
  if (!(await canEdit(user))) return json({ error: 'нет прав на изменение графика' }, 403);
  const ids = reqIds(body);
  if (!ids) return json({ error: 'неверный запрос' }, 400);
  const all = await db('shift_requests?select=*&id=in.(' + ids.join(',') + ')');
  if (!all.length) return json({ error: 'запрос не найден в базе — подождите пару секунд и повторите' }, 404);
  const rqs = all.filter((q: any) => q.status === 'open').sort((a: any, b: any) => (a.day < b.day ? -1 : 1));
  if (!rqs.length) return json({ error: 'запрос уже закрыт' }, 400);
  const days = [...new Set(rqs.map((q: any) => q.day))] as string[];
  const staff = await db('staff?select=id,name,tg_id&order=sort');
  const roster = await db('roster?select=staff_id,day,shift&day=in.(' + days.join(',') + ')');
  const planned = new Set(roster.map((r: any) => r.day + '_' + r.staff_id + '_' + r.shift));
  // кому слать: тем, кто свободен хотя бы в один из дней (и, при напоминании, ещё не ответил на него)
  let answered = new Set<string>();
  if (body.remind) answered = new Set((await db('request_replies?select=req_id,staff_id&req_id=in.(' + rqs.map((q: any) => q.id).join(',') + ')')).map((r: any) => r.req_id + '_' + r.staff_id));
  const open = (sid: string) => rqs.some((q: any) => !planned.has(q.day + '_' + sid + '_' + q.shift) && !answered.has(q.id + '_' + sid));
  const shifts = [...new Set(rqs.map((q: any) => q.shift))] as string[];
  const many = rqs.length > 1;
  const lines = shifts.map(sh => '• ' + daysText(rqs.filter((q: any) => q.shift === sh).map((q: any) => q.day)) + ' — ' + shiftText(sh, true)).join('\n');
  const need = rqs[0].need, note = rqs.find((q: any) => q.note)?.note;
  const title = (body.remind ? 'Напоминание: нужны люди' : 'Нужны люди') + (many ? (shifts.length === 1 ? (shifts[0] === 'n' ? ' на ночные смены' : ' на дневные смены') : ' на смены') : ' на смену');
  const text = '🙋 <b>' + title + '</b>\n\n' + lines + (many ? '\n(' + smen(rqs.length) + ')' : '') +
    '\nНужно: <b>' + need + ' чел.' + (many ? ' на смену' : '') + '</b>' + (note ? '\n💬 ' + esc(note) : '') +
    '\n\n' + (many ? 'Откройте график и отметьте дни, когда сможете выйти.' : 'Откройте график и отметьте: ✅ смогу или ❌ не смогу.');
  const appUrl = env('APP_URL') || APP_URL_DEFAULT;
  const sent: string[] = [], noLink: string[] = [], failed: { name: string; reason: string }[] = [];
  for (const s of staff) {
    if (!open(s.id)) continue;
    if (s.tg_id == null) { noLink.push(s.name); continue; }
    const res = await tgSend(token, Number(s.tg_id), text, appUrl, '🙋 Ответить');
    if (res.ok) sent.push(s.name);
    else failed.push({ name: s.name, reason: /blocked|chat not found|initiate/i.test(res.description || '') ? 'не запускал бота или заблокировал его' : String(res.description || 'ошибка') });
  }
  return json({ sent, noLink, failed, req: rqs.length });
}
// сотрудник ответил — одно сообщение тому, кто создал запрос (по всей пачке дней)
async function sendReply(user: { id: number }, body: any, token: string): Promise<Response> {
  const ids = reqIds(body);
  if (!ids) return json({ error: 'неверный запрос' }, 400);
  const me = (await db('staff?select=id,name&tg_id=eq.' + Number(user.id)))[0];
  if (!me) return json({ error: 'вы не привязаны к графику' }, 403);
  const rqs = (await db('shift_requests?select=*&id=in.(' + ids.join(',') + ')')).sort((a: any, b: any) => (a.day < b.day ? -1 : 1));
  if (!rqs.length) return json({ error: 'запрос не найден' }, 404);
  const reps = await db('request_replies?select=req_id,staff_id,answer&req_id=in.(' + rqs.map((q: any) => q.id).join(',') + ')');
  const mine = reps.filter((r: any) => r.staff_id === me.id);
  if (!mine.length) return json({ error: 'ответ ещё не сохранён в базе' }, 409);
  const creator = rqs[0].created_tg;
  if (!creator || Number(creator) === Number(user.id)) return json({ ok: true, skipped: true });
  const ans = (q: any) => (mine.find((r: any) => r.req_id === q.id) || {}).answer;
  const yesCnt = (q: any) => reps.filter((r: any) => r.req_id === q.id && r.answer === 'yes').length;
  let text;
  if (rqs.length === 1) {
    const q = rqs[0], a = ans(q), no = reps.filter((r: any) => r.req_id === q.id).length - yesCnt(q);
    text = (a === 'yes' ? '✅ ' : '❌ ') + '<b>' + esc(me.name) + '</b> — ' + (a === 'yes' ? 'сможет выйти' : 'не сможет') +
      '\n• ' + dayText(q.day) + ' — ' + shiftText(q.shift, true) + '\n\nОтветили: ✅ ' + yesCnt(q) + ' · ❌ ' + no + ' (нужно ' + q.need + ')';
  } else {
    const yes = rqs.filter((q: any) => ans(q) === 'yes'), no = rqs.filter((q: any) => ans(q) === 'no');
    const sh = [...new Set(rqs.map((q: any) => q.shift))] as string[];
    text = '🙋 <b>' + esc(me.name) + '</b> ответил на запрос (' + (sh.length === 1 ? shiftText(sh[0], false) : 'смены') + ', ' + short(rqs[0].day) + '–' + short(rqs[rqs.length - 1].day) + ')' +
      '\n✅ сможет: ' + (yes.length ? yes.map((q: any) => short(q.day)).join(', ') : '—') +
      '\n❌ не сможет: ' + (no.length ? no.map((q: any) => short(q.day)).join(', ') : '—') +
      '\n\n«Смогут» по дням: ' + rqs.map((q: any) => short(q.day) + ' — ' + yesCnt(q) + '/' + q.need).join(' · ');
  }
  const res = await tgSend(token, Number(creator), text, env('APP_URL') || APP_URL_DEFAULT, '📅 Открыть график');
  return json({ ok: !!res.ok });
}

// ---------- файл программы: бот присылает его самому человеку (для флешки) ----------
const FILE_NAME = /^O\d{1,8}(\.(NC|TXT|nc|txt))?$/;
const FILE_TEXT = /^[\x09\x0A\x0D\x20-\x7E]*$/;          // станку — только латиница, цифры и знаки
async function sendFile(user: { id: number }, body: any, token: string): Promise<Response> {
  if (Number(user.id) !== OWNER_ID) {
    const u = await db('users?select=role&id=eq.' + encodeURIComponent(String(user.id)));
    if (!u.length || !FILE_ROLES.includes(u[0].role)) return json({ error: 'нет доступа — дождитесь, пока админ одобрит заявку' }, 403);
  }
  const name = String(body.name || ''), text = String(body.content || '');
  if (!FILE_NAME.test(name)) return json({ error: 'имя файла должно быть вида O1234' }, 400);
  if (!text.length || text.length > 200000) return json({ error: 'файл пустой или слишком большой' }, 400);
  if (!FILE_TEXT.test(text)) return json({ error: 'в программе есть русские буквы или спецсимволы — станок их не прочитает' }, 400);
  const fd = new FormData();
  fd.append('chat_id', String(user.id));
  fd.append('document', new Blob([text], { type: 'text/plain' }), name);
  fd.append('caption', '📄 ' + name + ' — скачайте файл и скопируйте на флешку');
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendDocument', { method: 'POST', body: fd });
  const res = await r.json().catch(() => ({ ok: false, description: 'HTTP ' + r.status }));
  if (!res.ok) return json({ error: /blocked|chat not found|initiate/i.test(res.description || '') ? 'бот не может написать вам — нажмите «Старт» в чате с ботом' : String(res.description || 'ошибка Telegram') }, 502);
  return json({ ok: true });
}

// ---------- привязка входа в базу к Telegram ----------
// Приложение входит в Supabase анонимно и присылает сюда свой токен вместе с подписью Telegram.
// Мы проверили подпись, теперь записываем Telegram ID в app_metadata этого входа.
// app_metadata меняет только сервер, поэтому база может доверять этой записи (setup9.sql).
async function bind(user: { id: number }, body: any): Promise<Response> {
  const token = String(body.access_token || '');
  if (!/^[A-Za-z0-9._-]{20,4096}$/.test(token)) return json({ error: 'нет токена входа' }, 400);
  const me = await fetch(base() + '/auth/v1/user', { headers: { apikey: secretKey(), Authorization: 'Bearer ' + token } });
  if (!me.ok) return json({ error: 'вход в базу недействителен — откройте приложение заново' }, 401);
  const au = await me.json().catch(() => ({}));
  if (!au || !au.id || !SAFE_ID.test(String(au.id))) return json({ error: 'вход в базу недействителен' }, 401);
  const r = await fetch(base() + '/auth/v1/admin/users/' + au.id, {
    method: 'PUT', headers: { ...srvHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_metadata: { tg_id: Number(user.id) } })
  });
  if (!r.ok) return json({ error: 'не удалось привязать вход: ' + r.status + ' ' + (await r.text()).slice(0, 150) }, 502);
  return json({ ok: true, tg_id: Number(user.id) });
}

// ---------- обработчик ----------
export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'нужен POST' }, 405);
  const token = env('TELEGRAM_BOT_TOKEN');
  if (!token) return json({ error: 'в Supabase не задан секрет TELEGRAM_BOT_TOKEN' }, 500);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'неверный запрос' }, 400); }

  // имя бота для кнопки «Войти через Telegram» (без входа: это не секрет)
  if (body.action === 'bot') { try { return json({ username: await botName(token) }); } catch (e) { return json({ error: (e as Error).message }, 502); } }

  // кого показать на экране входа по PIN: только тех, кому админ задал PIN (имена, без кодов)
  if (body.action === 'pin_people') {
    try {
      const ids = (await db('user_pins?select=id')).map((p: any) => String(p.id)).filter((i: string) => SAFE_ID.test(i));
      if (!ids.length) return json({ people: [] });
      const us = await db('users?select=id,name,role&id=in.(' + ids.join(',') + ')');
      const people = ids.map((id: string) => {
        const u = us.find((x: any) => String(x.id) === id);
        if (Number(id) === OWNER_ID) return { id, name: (u && u.name) || 'Админ' };
        return u && !['pending', 'blocked'].includes(u.role) ? { id, name: u.name } : null;
      }).filter(Boolean);
      return json({ people });
    } catch (e) { return json({ error: (e as Error).message }, 500); }
  }
  // вход по PIN-коду
  if (body.action === 'pin_login') { try { return await pinLogin(body, token); } catch (e) { return json({ error: (e as Error).message }, 500); } }

  let user;
  try {
    user = body.initData ? await checkInitData(String(body.initData), token)
      : body.session ? await checkSession(body.session, token)
      : await checkLogin(body.login, token);
  } catch (e) { return json({ error: (e as Error).message }, 401); }
  if (body.action === 'login' || body.action === 'whoami') return json({ ok: true, user });

  try {
    if (body.action === 'bind') return await bind(user, body);
    if (body.action === 'pin_set' || body.action === 'pin_list') return await pinAdmin(user, body, token);
    if (body.action === 'file') return await sendFile(user, body, token);
    if (body.action === 'request') return await sendRequest(user, body, token);
    if (body.action === 'reply') return await sendReply(user, body, token);
    if (Number(user.id) !== OWNER_ID) {
      const u = await db('users?select=role&id=eq.' + encodeURIComponent(String(user.id)));
      if (!u.length || !EDIT_ROLES.includes(u[0].role)) return json({ error: 'нет прав на изменение графика' }, 403);
    }
    const changes = (Array.isArray(body.changes) ? body.changes : []).filter((c: any) => c &&
      SAFE_ID.test(String(c.staff_id)) && ISO.test(String(c.day)) && SHIFTS.includes(c.from ?? '') && SHIFTS.includes(c.to ?? '') && (c.from ?? '') !== (c.to ?? ''));
    if (!changes.length) return json({ sent: [], noLink: [], failed: [], skipped: 0 });
    if (changes.length > 500) return json({ error: 'слишком много изменений за раз' }, 400);

    const sids = [...new Set(changes.map((c: any) => c.staff_id))] as string[];
    const days = [...new Set(changes.map((c: any) => c.day))] as string[];
    const staff = await db('staff?select=id,name,tg_id&id=in.(' + sids.join(',') + ')');
    const roster = await db('roster?select=staff_id,day,shift&staff_id=in.(' + sids.join(',') + ')&day=in.(' + days.join(',') + ')');
    const now: Record<string, string> = {};
    for (const r of roster) now[r.day + '_' + r.staff_id] = r.shift;

    // уведомляем только о том, что действительно сохранено в базе
    const by: Record<string, any[]> = {};
    let skipped = 0;
    for (const c of changes) {
      if ((now[c.day + '_' + c.staff_id] || '') !== (c.to || '')) { skipped++; continue; }
      (by[c.staff_id] = by[c.staff_id] || []).push({ day: c.day, from: c.from || '', to: c.to || '' });
    }
    const appUrl = env('APP_URL') || APP_URL_DEFAULT;
    const sent: string[] = [], noLink: string[] = [], failed: { name: string; reason: string }[] = [];
    for (const s of staff) {
      const list = by[s.id]; if (!list) continue;
      if (s.tg_id == null) { noLink.push(s.name); continue; }
      const res = await tgSend(token, Number(s.tg_id), buildMessage(list), appUrl);
      if (res.ok) sent.push(s.name);
      else failed.push({ name: s.name, reason: /blocked|chat not found|initiate/i.test(res.description || '') ? 'не запускал бота или заблокировал его' : String(res.description || 'ошибка') });
    }
    return json({ sent, noLink, failed, skipped });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}

if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handler);
