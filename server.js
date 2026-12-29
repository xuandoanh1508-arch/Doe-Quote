'use strict';
/* Doe Quote Cloud - may chu dong bo bao gia nhieu cua hang / nhieu thiet bi */
const express = require('express'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const PORT = +process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
const COLLS = ['customers', 'catalog', 'quotes'];
const SESSION_DAYS = 60;
fs.mkdirSync(path.join(DATA_DIR, 'backups'), { recursive: true });

const now = () => new Date().toISOString();
const rid = () => crypto.randomBytes(9).toString('hex');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

/* ---------------- luu tru (file JSON, ghi nguyen tu) ---------------- */
let S;
if (fs.existsSync(DB_FILE)) {
  try { S = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch (e) { console.error('LOI: file du lieu ' + DB_FILE + ' bi hong. Hay khoi phuc tu thu muc backups/ roi chay lai.'); process.exit(1); }
} else S = { users: {}, stores: {}, sessions: {}, resets: {} };
S.resets = S.resets || {};
let dirty = false, timer = null;
function persist() { dirty = true; if (!timer) timer = setTimeout(flush, 400); }
function flush() {
  clearTimeout(timer); timer = null; if (!dirty) return; dirty = false;
  const tmp = DB_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(S)); fs.renameSync(tmp, DB_FILE);
}
function dailyBackup() {
  try {
    flush();
    const f = path.join(DATA_DIR, 'backups', 'db-' + new Date().toISOString().slice(0, 10) + '.json');
    if (!fs.existsSync(f) && fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, f);
    const all = fs.readdirSync(path.join(DATA_DIR, 'backups')).filter(x => x.startsWith('db-')).sort();
    all.slice(0, Math.max(0, all.length - 30)).forEach(x => fs.unlinkSync(path.join(DATA_DIR, 'backups', x)));
  } catch (e) { console.error('backup loi:', e.message); }
}
['SIGINT', 'SIGTERM'].forEach(sg => process.on(sg, () => { flush(); process.exit(0); }));
setInterval(dailyBackup, 3600e3);

/* ---------------- tai khoan ---------------- */
async function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: (await scrypt(pw, salt, 64)).toString('hex') };
}
async function checkPw(u, pw) {
  const h = await scrypt(pw, u.salt, 64), b = Buffer.from(u.hash, 'hex');
  return h.length === b.length && crypto.timingSafeEqual(h, b);
}
async function mkUser({ username, name, role, storeId, password, mustChange = true }) {
  const id = rid(), p = await hashPw(password);
  S.users[id] = { id, username, name, role, storeId: storeId || null, ...p, active: true, mustChange, createdAt: now(), lastLogin: null };
  return S.users[id];
}
async function setPw(u, pw, mustChange) {
  Object.assign(u, await hashPw(pw)); u.mustChange = mustChange; delete S.resets[u.id];
}
function dropSessions(uid, except) {
  for (const k of Object.keys(S.sessions)) if (S.sessions[k].uid === uid && k !== except) delete S.sessions[k];
}
const USER_RE = /^[a-z0-9._-]{3,32}$/;
const vUser = x => { x = String(x || '').trim().toLowerCase(); return USER_RE.test(x) ? x : null; };
const vPw = p => typeof p === 'string' && p.length >= 6 && p.length <= 100;
const vName = n => typeof n === 'string' && n.trim().length >= 1 && n.trim().length <= 80;
const userTaken = u => Object.values(S.users).some(x => x.username === u);
const pub = u => ({
  id: u.id, username: u.username, name: u.name, role: u.role, storeId: u.storeId,
  storeName: u.storeId && S.stores[u.storeId] ? S.stores[u.storeId].name : '', mustChange: !!u.mustChange
});

/* ---------------- cua hang ---------------- */
const SEED_CATALOG = [
  { id: 'p1', code: 'TK001', name: 'Thiết kế thiệp cưới', unit: 'gói', price: 150000 },
  { id: 'p2', code: 'TK002', name: 'Thiết kế card visit', unit: 'mẫu', price: 80000 },
  { id: 'p3', code: 'TK003', name: 'Thiết kế catalogue', unit: 'trang', price: 200000 },
  { id: 'p4', code: 'IN001', name: 'In thiệp cưới', unit: 'tờ', price: 500 },
  { id: 'p5', code: 'IN002', name: 'In tờ rơi', unit: 'tờ', price: 350 },
  { id: 'p6', code: 'GC001', name: 'Cán màng', unit: 'tờ', price: 100 }
];
function newStore(name, note) {
  const id = rid(), coll = { customers: {}, catalog: {}, quotes: {} };
  SEED_CATALOG.forEach(p => coll.catalog[p.id] = { d: { ...p }, r: 1 });
  S.stores[id] = {
    id, name, note: note || '', active: true, createdAt: now(), lastActive: null, rev: 1, coll,
    settings: { d: { brand: name, phone: '', email: '', address: '', tax: 0, currency: 'VND', theme: 'navy' }, r: 1 }
  };
  return S.stores[id];
}
function removeStore(id) {
  delete S.stores[id];
  for (const u of Object.values(S.users)) if (u.storeId === id) { dropSessions(u.id); delete S.users[u.id]; }
}

/* ---------------- so bao gia / don hang khong trung ---------------- */
function maxSeq(st, prefix) {
  const re = new RegExp('^' + prefix + '-(\\d+)$'); let m = 0;
  for (const r of Object.values(st.coll.quotes)) {
    if (r.x) continue;
    for (const n of [r.d.no, r.d.quoteNo]) { const x = re.exec(n || ''); if (x) m = Math.max(m, +x[1]); }
  }
  return m;
}
function fixQuoteNo(st, rec) {
  if (typeof rec.no !== 'string' || !rec.no) return false;
  const taken = Object.entries(st.coll.quotes).some(([k, r]) => !r.x && k !== rec.id && r.d.no === rec.no);
  if (!taken) return false;
  const prefix = rec.no.startsWith('DH') ? 'DH' : 'BG';
  rec.no = prefix + '-' + String(maxSeq(st, prefix) + 1).padStart(5, '0');
  return true;
}

/* ---------------- ung dung ---------------- */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-requested-with'] !== 'doe')
    return res.status(403).json({ error: 'Yêu cầu không hợp lệ.' });
  res.setHeader('Cache-Control', 'no-store'); next();
});

function cookies(h) {
  const o = {};
  (h || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}
function setCookie(req, res, token, maxAge) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`);
}
function auth(req, res, next) {
  const t = cookies(req.headers.cookie).sid, k = t && sha(t), s = k && S.sessions[k];
  const no = m => res.status(401).json({ error: m || 'Chưa đăng nhập hoặc phiên đã hết hạn.' });
  if (!s) return no();
  if (Date.now() - new Date(s.last) > SESSION_DAYS * 864e5) { delete S.sessions[k]; persist(); return no(); }
  const u = S.users[s.uid];
  if (!u || !u.active) return no('Tài khoản đã bị khóa.');
  if (u.storeId) { const st = S.stores[u.storeId]; if (!st || !st.active) return no('Cửa hàng đang bị tạm khóa. Vui lòng liên hệ quản trị.'); }
  if (Date.now() - new Date(s.last) > 36e5) { s.last = now(); persist(); }
  req.user = u; req.sk = k; next();
}
const role = (...r) => (req, res, next) => r.includes(req.user.role) ? next() : res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này.' });
const noForce = (req, res, next) => req.user.mustChange ? res.status(403).json({ error: 'Vui lòng đổi mật khẩu trước khi tiếp tục.', mustChange: true }) : next();
const A = wrap => (req, res, next) => Promise.resolve(wrap(req, res, next)).catch(e => { console.error(e); res.status(500).json({ error: 'Lỗi máy chủ.' }); });

/* ---- trang giới thiệu + danh sách chờ (không cần đăng nhập) ---- */
app.use('/api/waitlist', require('./waitlist')());
app.get('/gioi-thieu', (req, res) => res.sendFile(path.join(__dirname, 'public', 'landing.html')));

/* ---- đăng nhập ---- */
const fails = new Map();
app.post('/api/login', A(async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase(), pw = String(req.body?.password || '');
  const key = req.ip + '|' + username, f = fails.get(key), fresh = f && Date.now() - f.t < 15 * 6e4;
  if (fresh && f.n >= 8) return res.status(429).json({ error: 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' });
  const u = Object.values(S.users).find(x => x.username === username);
  const ok = u ? await checkPw(u, pw) : (await scrypt(pw, 'x', 64), false);
  if (!ok) { fails.set(key, { n: (fresh ? f.n : 0) + 1, t: Date.now() }); return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }); }
  if (!u.active) return res.status(403).json({ error: 'Tài khoản đã bị khóa. Vui lòng liên hệ quản lý.' });
  if (u.storeId && !S.stores[u.storeId]?.active) return res.status(403).json({ error: 'Cửa hàng đang bị tạm khóa. Vui lòng liên hệ quản trị.' });
  fails.delete(key);
  const token = crypto.randomBytes(32).toString('hex');
  S.sessions[sha(token)] = { uid: u.id, created: now(), last: now(), ua: String(req.headers['user-agent'] || '').slice(0, 120) };
  u.lastLogin = now(); persist();
  setCookie(req, res, token, SESSION_DAYS * 86400);
  res.json({ user: pub(u) });
}));
/* quên mật khẩu: gửi yêu cầu tới người quản lý trực tiếp (nhân viên → chủ cửa hàng, chủ cửa hàng → quản trị) */
const forgotHits = new Map();
app.post('/api/forgot', (req, res) => {
  const f = forgotHits.get(req.ip), fresh = f && Date.now() - f.t < 15 * 6e4;
  if (fresh && f.n >= 5) return res.status(429).json({ error: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút.' });
  forgotHits.set(req.ip, { n: (fresh ? f.n : 0) + 1, t: fresh ? f.t : Date.now() });
  const u = Object.values(S.users).find(x => x.username === String(req.body?.username || '').trim().toLowerCase());
  if (u && u.active && u.role !== 'admin' && S.stores[u.storeId]?.active) { S.resets[u.id] = now(); persist(); }
  res.json({ ok: true }); // luôn trả lời giống nhau để không lộ tài khoản nào tồn tại
});
app.post('/api/logout', (req, res) => {
  const t = cookies(req.headers.cookie).sid; if (t) { delete S.sessions[sha(t)]; persist(); }
  setCookie(req, res, '', 0); res.json({ ok: true });
});
app.get('/api/me', auth, (req, res) => res.json({ user: pub(req.user) }));
app.post('/api/me/password', auth, A(async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  if (!(await checkPw(req.user, String(oldPassword || '')))) return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
  if (!vPw(newPassword)) return res.status(400).json({ error: 'Mật khẩu mới cần từ 6 ký tự.' });
  await setPw(req.user, newPassword, false); dropSessions(req.user.id, req.sk); persist(); res.json({ ok: true });
}));
app.post('/api/me/logout-all', auth, (req, res) => { dropSessions(req.user.id, req.sk); persist(); res.json({ ok: true }); });

/* ---- đồng bộ dữ liệu cửa hàng ---- */
const storeUser = [auth, role('owner', 'staff'), noForce];
app.get('/api/sync', storeUser, (req, res) => {
  const st = S.stores[req.user.storeId], since = +req.query.since || 0, out = { rev: st.rev };
  for (const c of COLLS) {
    const up = [], del = [];
    for (const [id, r] of Object.entries(st.coll[c])) if (r.r > since) (r.x ? del : up).push(r.x ? id : r.d);
    out[c] = { up, del };
  }
  if (st.settings.r > since) out.settings = st.settings.d;
  res.json(out);
});
const okRec = r => r && typeof r === 'object' && !Array.isArray(r) && typeof r.id === 'string' && /^[\w-]{1,64}$/.test(r.id);
app.post('/api/push', storeUser, (req, res) => {
  const st = S.stores[req.user.storeId], b = req.body || {}, fixed = [];
  if (b.settings !== undefined) {
    if (req.user.role !== 'owner') return res.status(403).json({ error: 'Chỉ chủ cửa hàng được thay đổi cài đặt.' });
    if (!b.settings || typeof b.settings !== 'object' || Array.isArray(b.settings)) return res.status(400).json({ error: 'Cài đặt không hợp lệ.' });
    st.settings = { d: b.settings, r: ++st.rev };
  }
  for (const c of COLLS) {
    const ch = b.changes && b.changes[c]; if (!ch) continue;
    for (const rec of Array.isArray(ch.up) ? ch.up : []) {
      if (!okRec(rec)) continue;
      const changed = c === 'quotes' && fixQuoteNo(st, rec);
      st.coll[c][rec.id] = { d: rec, r: ++st.rev };
      if (changed) fixed.push(rec);
    }
    if (c === 'quotes' && req.user.role !== 'owner') continue; // nhân viên không xóa phiếu
    for (const id of Array.isArray(ch.del) ? ch.del : []) {
      if (typeof id === 'string' && st.coll[c][id] && !st.coll[c][id].x) st.coll[c][id] = { d: { id }, r: ++st.rev, x: 1 };
    }
  }
  st.lastActive = now(); persist();
  res.json({ ok: true, rev: st.rev, fixed: { quotes: fixed } });
});

/* ---- nhân viên (chủ cửa hàng) ---- */
const staffRow = u => ({ id: u.id, username: u.username, name: u.name, role: u.role, active: u.active, lastLogin: u.lastLogin, createdAt: u.createdAt, resetRequested: S.resets[u.id] || null });
const ownStaff = (req, res) => {
  const u = S.users[req.params.id];
  if (!u || u.storeId !== req.user.storeId || u.role !== 'staff') { res.status(404).json({ error: 'Không tìm thấy nhân viên.' }); return null; }
  return u;
};
app.get('/api/staff', auth, role('owner'), noForce, (req, res) => {
  const list = Object.values(S.users).filter(u => u.storeId === req.user.storeId)
    .sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.createdAt.localeCompare(b.createdAt)));
  res.json({ users: list.map(staffRow) });
});
app.post('/api/staff', auth, role('owner'), noForce, A(async (req, res) => {
  const { name, password } = req.body || {}, username = vUser(req.body?.username);
  if (!username) return res.status(400).json({ error: 'Tên đăng nhập 3–32 ký tự (a-z, 0-9, . _ -).' });
  if (!vName(name)) return res.status(400).json({ error: 'Vui lòng nhập tên nhân viên.' });
  if (!vPw(password)) return res.status(400).json({ error: 'Mật khẩu cần từ 6 ký tự.' });
  if (userTaken(username)) return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại.' });
  const u = await mkUser({ username, name: name.trim(), role: 'staff', storeId: req.user.storeId, password });
  persist(); res.json({ user: staffRow(u) });
}));
app.put('/api/staff/:id', auth, role('owner'), noForce, (req, res) => {
  const u = ownStaff(req, res); if (!u) return;
  if (req.body.name !== undefined) { if (!vName(req.body.name)) return res.status(400).json({ error: 'Tên không hợp lệ.' }); u.name = req.body.name.trim(); }
  if (req.body.active !== undefined) { u.active = !!req.body.active; if (!u.active) dropSessions(u.id); }
  persist(); res.json({ user: staffRow(u) });
});
app.post('/api/staff/:id/password', auth, role('owner'), noForce, A(async (req, res) => {
  const u = ownStaff(req, res); if (!u) return;
  if (!vPw(req.body?.password)) return res.status(400).json({ error: 'Mật khẩu cần từ 6 ký tự.' });
  await setPw(u, req.body.password, true); dropSessions(u.id); persist(); res.json({ ok: true });
}));
app.delete('/api/staff/:id', auth, role('owner'), noForce, (req, res) => {
  const u = ownStaff(req, res); if (!u) return;
  dropSessions(u.id); delete S.users[u.id]; persist(); res.json({ ok: true });
});

/* ---- quản trị tổng ---- */
const adm = [auth, role('admin'), noForce];
const qType = q => q.type || ((q.status === 'completed' || q.status === 'paid') ? 'order' : 'quote');
function storeStats(st, f) {
  const row = { bg: { n: 0, v: 0 }, dh: { n: 0, v: 0 }, paid: 0, cancelled: 0 }, months = {};
  for (const r of Object.values(st.coll.quotes)) {
    if (r.x) continue;
    const q = r.d, d = String(q.date || '').slice(0, 10);
    if ((f.from && d < f.from) || (f.to && d > f.to)) continue;
    const t = qType(q) === 'order' ? 'dh' : 'bg';
    if ((f.type === 'quote' && t !== 'bg') || (f.type === 'order' && t !== 'dh')) continue;
    if (q.status === 'cancelled') { row.cancelled++; continue; }
    const v = Number(q.total) || 0;
    row[t].n++; row[t].v += v; if (q.status === 'paid') row.paid += v;
    const m = d.slice(0, 7) || '----'; (months[m] = months[m] || { bg: 0, dh: 0 })[t] += v;
  }
  row.total = row.bg.v + row.dh.v;
  return { row, months };
}
app.get('/api/admin/stats', adm, (req, res) => {
  const f = { from: req.query.from || '', to: req.query.to || '', type: req.query.type || 'all' }, sid = req.query.storeId || '';
  const perStore = [], months = {}, tot = { bg: { n: 0, v: 0 }, dh: { n: 0, v: 0 }, total: 0, paid: 0, cancelled: 0 };
  for (const st of Object.values(S.stores)) {
    if (sid && st.id !== sid) continue;
    const { row, months: mm } = storeStats(st, f);
    perStore.push({ id: st.id, name: st.name, active: st.active, ...row });
    for (const k of ['bg', 'dh']) { tot[k].n += row[k].n; tot[k].v += row[k].v; }
    tot.total += row.total; tot.paid += row.paid; tot.cancelled += row.cancelled;
    for (const [m, v] of Object.entries(mm)) { const x = months[m] = months[m] || { bg: 0, dh: 0 }; x.bg += v.bg; x.dh += v.dh; }
  }
  perStore.sort((a, b) => b.total - a.total);
  const ms = Object.keys(months).sort().slice(-24).map(m => ({ m, ...months[m], total: months[m].bg + months[m].dh }));
  res.json({ totals: { ...tot, stores: perStore.length, activeStores: perStore.filter(x => x.active).length }, perStore, months: ms });
});
function storeRow(st) {
  const users = Object.values(S.users).filter(u => u.storeId === st.id), owner = users.find(u => u.role === 'owner');
  let bg = 0, dh = 0;
  for (const r of Object.values(st.coll.quotes)) if (!r.x) (qType(r.d) === 'order' ? dh++ : bg++);
  return {
    id: st.id, name: st.name, note: st.note, active: st.active, createdAt: st.createdAt, lastActive: st.lastActive,
    owner: owner ? { username: owner.username, name: owner.name, lastLogin: owner.lastLogin, resetRequested: S.resets[owner.id] || null } : null,
    staffCount: users.filter(u => u.role === 'staff').length, bg, dh
  };
}
app.get('/api/admin/stores', adm, (req, res) => res.json({ stores: Object.values(S.stores).map(storeRow).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) }));
app.post('/api/admin/stores', adm, A(async (req, res) => {
  const { name, note, ownerName, password } = req.body || {}, username = vUser(req.body?.ownerUsername);
  if (!vName(name)) return res.status(400).json({ error: 'Vui lòng nhập tên cửa hàng.' });
  if (!username) return res.status(400).json({ error: 'Tên đăng nhập chủ cửa hàng 3–32 ký tự (a-z, 0-9, . _ -).' });
  if (!vPw(password)) return res.status(400).json({ error: 'Mật khẩu cần từ 6 ký tự.' });
  if (userTaken(username)) return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại.' });
  const st = newStore(name.trim(), String(note || '').slice(0, 300));
  await mkUser({ username, name: vName(ownerName) ? ownerName.trim() : 'Chủ cửa hàng', role: 'owner', storeId: st.id, password });
  persist(); res.json({ store: storeRow(st) });
}));
app.put('/api/admin/stores/:id', adm, (req, res) => {
  const st = S.stores[req.params.id]; if (!st) return res.status(404).json({ error: 'Không tìm thấy cửa hàng.' });
  if (req.body.name !== undefined) { if (!vName(req.body.name)) return res.status(400).json({ error: 'Tên cửa hàng không hợp lệ.' }); st.name = req.body.name.trim(); }
  if (req.body.note !== undefined) st.note = String(req.body.note).slice(0, 300);
  if (req.body.active !== undefined) {
    st.active = !!req.body.active;
    if (!st.active) for (const u of Object.values(S.users)) if (u.storeId === st.id) dropSessions(u.id);
  }
  persist(); res.json({ store: storeRow(st) });
});
app.post('/api/admin/stores/:id/password', adm, A(async (req, res) => {
  const owner = Object.values(S.users).find(u => u.storeId === req.params.id && u.role === 'owner');
  if (!owner) return res.status(404).json({ error: 'Không tìm thấy chủ cửa hàng.' });
  if (!vPw(req.body?.password)) return res.status(400).json({ error: 'Mật khẩu cần từ 6 ký tự.' });
  await setPw(owner, req.body.password, true); dropSessions(owner.id); persist(); res.json({ ok: true });
}));
app.get('/api/admin/stores/:id/users', adm, (req, res) => {
  if (!S.stores[req.params.id]) return res.status(404).json({ error: 'Không tìm thấy cửa hàng.' });
  res.json({ users: Object.values(S.users).filter(u => u.storeId === req.params.id).map(staffRow) });
});
app.delete('/api/admin/stores/:id', adm, (req, res) => {
  const st = S.stores[req.params.id]; if (!st) return res.status(404).json({ error: 'Không tìm thấy cửa hàng.' });
  if ((req.body?.confirmName || '') !== st.name) return res.status(400).json({ error: 'Tên xác nhận không khớp.' });
  removeStore(st.id); persist(); res.json({ ok: true });
});

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.get('/admin', (req, res) => res.redirect('/admin.html'));
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, p) => { if (/\.(html|js|webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); }
}));

/* ---------------- khoi dong ---------------- */
(async () => {
  for (const [k, s] of Object.entries(S.sessions)) if (Date.now() - new Date(s.last) > SESSION_DAYS * 864e5) delete S.sessions[k];
  if (!Object.values(S.users).some(u => u.role === 'admin')) {
    const username = vUser(process.env.ADMIN_USER) || 'admin', pw = process.env.ADMIN_PASS || 'admin123';
    await mkUser({ username, name: 'Quản trị viên', role: 'admin', password: pw, mustChange: !process.env.ADMIN_PASS });
    console.log(process.env.ADMIN_PASS ? `>> Đã tạo tài khoản quản trị: ${username} (mật khẩu lấy từ biến ADMIN_PASS)` : `>> Đã tạo tài khoản quản trị mặc định: ${username} / ${pw}  (sẽ bắt buộc đổi mật khẩu khi đăng nhập lần đầu)`);
    persist();
  }
  if (process.env.RESET_USER && process.env.RESET_PASS) {
    const u = Object.values(S.users).find(x => x.username === process.env.RESET_USER.toLowerCase());
    if (u && vPw(process.env.RESET_PASS)) { await setPw(u, process.env.RESET_PASS, true); dropSessions(u.id); console.log('>> Đã đặt lại mật khẩu cho ' + u.username + ' (sẽ phải đổi khi đăng nhập). Hãy xóa RESET_USER/RESET_PASS rồi khởi động lại.'); persist(); }
    else console.log('>> RESET_USER không tồn tại hoặc RESET_PASS ngắn hơn 6 ký tự.');
  }
  flush(); dailyBackup();
  app.listen(PORT, () => console.log(`Doe Quote Cloud đang chạy: http://localhost:${PORT}   (quản trị: /admin.html)`));
})();
