require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const E = (k, d = '') => process.env[k] || d;
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(
  cookieSession({
    name: 'jm',
    keys: [E('SECRET_KEY') || crypto.randomBytes(32).toString('hex')],
    sameSite: 'lax',
    httpOnly: true,
    secure: !!process.env.VERCEL,
    maxAge: 12 * 3600 * 1000,
  })
);

/* ---------- config ---------- */
let BASE = E('BASE_URL');
const host = E('VERCEL_PROJECT_PRODUCTION_URL');
if (host && (!BASE || BASE.includes('localhost'))) BASE = 'https://' + host;
BASE = (BASE || 'http://localhost:5000').replace(/\/+$/, '');
const FEE = 500;
const DEMO = E('DEMO') === '1' && !E('PHONEPE_CLIENT_ID');
const ASSETS = path.join(__dirname, 'assets');

const F = {
  name: 'Full name', school_name: 'Name in school days', gender: 'Gender', whatsapp: 'WhatsApp number',
  phone: 'Alternative phone', email: 'Email', job: 'Occupation', blood: 'Blood group', sections: 'Sections studied',
  joined: 'Joining year', sslc: 'SSLC division & year', plus2: 'Plus Two division & year',
  last: 'Last class & year (if left)', house: 'House name', house_no: 'House number', native: 'Native place',
  post: 'Post office', pin: 'PIN', district: 'District', state: 'State', city: 'Current city', country: 'Country',
  address: 'Current address', consent: 'Consent', paid: 'Payment declared', txn_ref: 'Transaction reference',
};

/* ---------- helpers ---------- */
class HttpError extends Error {
  constructor(status, location) { super(String(status)); this.status = status; this.location = location; }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const safeEq = (a, b) => {
  const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};

let pool;
async function q(sql, params = []) {
  if (!pool) {
    pool = new Pool({ connectionString: E('DATABASE_URL'), max: 1, idleTimeoutMillis: 10000, connectionTimeoutMillis: 15000 });
  }
  let n = 0;
  const res = await pool.query(sql.replace(/\?/g, () => '$' + ++n), params);
  return res.command === 'SELECT' ? res.rows : res.rowCount;
}
async function get(i) {
  const r = await q('select * from reg where id=?', [i]);
  if (!r.length) throw new HttpError(404);
  return r[0];
}

/* ---------- PhonePe ---------- */
async function phonepe(method, p, body) {
  const live = E('PHONEPE_ENV') === 'production';
  const api = live ? 'https://api.phonepe.com/apis/pg' : 'https://api-preprod.phonepe.com/apis/pg-sandbox';
  const auth = live ? 'https://api.phonepe.com/apis/identity-manager' : api;
  const t = await fetch(auth + '/v1/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: E('PHONEPE_CLIENT_ID'),
      client_secret: E('PHONEPE_CLIENT_SECRET'),
      client_version: E('PHONEPE_CLIENT_VERSION', '1'),
      grant_type: 'client_credentials',
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!t.ok) throw new Error('PhonePe token error ' + t.status);
  const { access_token } = await t.json();
  const r = await fetch(api + p, {
    method,
    headers: { Authorization: 'O-Bearer ' + access_token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error('PhonePe error ' + r.status);
  return r.json();
}

/* ---------- badge PDF (100 x 140 mm) ---------- */
const MM = 72 / 25.4;
function pdfToBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
async function badge(r) {
  const W = 100 * MM, H = 140 * MM;
  const doc = new PDFDocument({ size: [W, H], margin: 0 });
  const green = '#1d6a99', gold = '#f5a623', dark = '#12303f';
  // y = baseline in mm measured from the bottom (same as the original design)
  const text = (s, y, size, col = '#000000') => {
    doc.font('Helvetica-Bold');
    s = String(s || '');
    while (size > 7) { doc.fontSize(size); if (doc.widthOfString(s) <= W - 10 * MM) break; size -= 1; }
    doc.fontSize(size).fillColor(col);
    doc.text(s, 0, H - y * MM - size * 0.718, { width: W, align: 'center', lineBreak: false });
  };
  const top = (mm) => H - mm * MM;
  doc.rect(0, 0, W, 34 * MM).fill(green);              // header band (top 34mm)
  doc.rect(0, 34 * MM, W, 2 * MM).fill(gold);
  text('JM', 122, 36, '#ffffff');
  text('ALUMNI MEET 2027', 112, 21, '#ffffff');

  // QR code (vector), 58mm square incl. quiet zone, bottom-left at (21mm, 50mm)
  const qr = QRCode.create(`${BASE}/p/${r.id}?k=${r.token}`, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size, border = 4, z = 58 * MM, m = z / (n + border * 2);
  const x0 = 21 * MM, y0 = top(50 + 58);
  doc.fillColor('#000000');
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++)
      if (qr.modules.get(row, col)) doc.rect(x0 + (col + border) * m, y0 + (row + border) * m, m + 0.2, m + 0.2).fill();

  text(r.name, 39, 24, dark);
  doc.image(path.join(ASSETS, 'lestora.png'), 29 * MM, top(19 + 14), { fit: [42 * MM, 14 * MM], align: 'center', valign: 'center' });
  doc.rect(0, H - 16 * MM, W, 16 * MM).fill(green);
  text('ATTENDEE', 5.8, 20, '#ffffff');
  return pdfToBuffer(doc);
}

/* ---------- mail ---------- */
async function mail(r, withbadge = false) {
  const extra = withbadge ? '\nYour badge is attached.\n' : '';
  const pay = withbadge ? '' : ` Your payment of Rs ${FEE} is successful.`;
  try {
    const tx = nodemailer.createTransport({
      host: E('SMTP_HOST', 'smtp.gmail.com'), port: 465, secure: true,
      auth: { user: E('SMTP_USER'), pass: E('SMTP_PASS') },
      connectionTimeout: 20000, socketTimeout: 20000,
    });
    const msg = {
      from: E('SMTP_USER'), to: r.email,
      subject: `JM Alumni Meet 2027: registration ${r.id}`,
      text: `Dear ${r.name},\n\nThank you for registering for JM Alumni Meet 2027.${pay}\n\nRegistration ID: ${r.id}\nDate: Sunday, 24 January 2027\n${extra}\nWarm regards,\nJM Alumni Meet Organising Team`,
    };
    if (withbadge) msg.attachments = [{ filename: r.id + '.pdf', content: await badge(r), contentType: 'application/pdf' }];
    await tx.sendMail(msg);
    await q('update reg set mailed=1 where id=?', [r.id]);
    return true;
  } catch (e) {
    console.error('mail failed:', e.message);
    return false;
  }
}

async function paid(i, txn) {
  const n = await q("update reg set status='PAID',txn=? where id=? and status!='PAID'", [txn, i]);
  if (n) { const r = await get(i); if (r.email) await mail(r); }
}

async function check(r) {
  if (!['PAID', 'VERIFY'].includes(r.status) && !DEMO) {
    const s = await phonepe('GET', `/checkout/v2/order/${r.id}/status`);
    if (s.state === 'COMPLETED' && s.amount === FEE * 100) await paid(r.id, s.orderId);
    else if (s.state === 'FAILED') await q("update reg set status='FAILED' where id=?", [r.id]);
  }
}

const own = async (req) => {
  const r = await get(req.params.i);
  if (!safeEq(r.token, req.query.k || '')) throw new HttpError(403);
  return r;
};

/* ---------- public routes (JSON for the static pages) ---------- */
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/api/draft-qr.svg', wrap(async (req, res) => {
  const svg = await QRCode.toString('DRAFT ONLY - this is not a payment QR', { type: 'svg', width: 240 });
  res.type('image/svg+xml').send(svg);
}));

app.post('/api/register', wrap(async (req, res) => {
  const d = {};
  for (const k of Object.keys(F)) d[k] = [].concat(req.body[k] ?? []).join(', ').trim().slice(0, 300);
  if (!['name', 'whatsapp', 'email', 'sections', 'city', 'consent'].every((k) => d[k]) || d.consent !== 'Yes')
    return res.status(400).json({ error: 'Fill all required fields, choose a section and give consent.' });
  const id = 'JM27-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const token = crypto.randomBytes(16).toString('base64url');
  const created = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const keys = Object.keys(F);
  const cols = ['id', 'token', 'created', 'status', ...keys].map((c) => `"${c}"`).join(',');
  const ph = new Array(keys.length + 4).fill('?').join(',');
  await q(`insert into reg(${cols}) values(${ph})`, [id, token, created, 'PENDING', ...keys.map((k) => d[k])]);
  res.json({ redirect: `/pay/${id}?k=${token}` });
}));

app.get('/api/pay/:i', wrap(async (req, res) => {
  const r = await own(req);
  if (['PAID', 'VERIFY'].includes(r.status)) return res.json({ redirect: `/done/${r.id}?k=${r.token}` });
  res.json({ id: r.id, name: r.name, fee: FEE });
}));

// "Pay Now" button: starts the gateway checkout
app.post('/api/pay/:i', wrap(async (req, res) => {
  const r = await own(req);
  const back = `${BASE}/done/${r.id}?k=${r.token}`;
  if (['PAID', 'VERIFY'].includes(r.status)) return res.json({ redirect: back });
  if (DEMO) return res.json({ redirect: `/demo/${r.id}?k=${r.token}` });
  const p = await phonepe('POST', '/checkout/v2/pay', {
    merchantOrderId: r.id, amount: FEE * 100,
    paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: back } },
  });
  res.json({ redirect: p.redirectUrl });
}));

app.get('/api/demo/:i', wrap(async (req, res) => {
  if (!DEMO) throw new HttpError(404);
  const r = await own(req);
  res.json({ id: r.id, name: r.name, fee: FEE });
}));

app.post('/api/demo/:i', wrap(async (req, res) => {
  if (!DEMO) throw new HttpError(404);
  const r = await own(req);
  await paid(r.id, 'DEMO');
  res.json({ redirect: `/done/${r.id}?k=${r.token}` });
}));

app.get('/api/done/:i', wrap(async (req, res) => {
  await check(await own(req));
  const r = await get(req.params.i);
  res.json({ id: r.id, name: r.name, email: r.email, status: r.status, mailed: r.mailed, txn_ref: r.txn_ref });
}));

app.get('/api/p/:i', wrap(async (req, res) => {
  const r = await own(req);
  if (r.status !== 'PAID') throw new HttpError(404);
  res.json({ id: r.id, name: r.name, whatsapp: r.whatsapp, email: r.email, job: r.job, blood: r.blood, sections: r.sections, joined: r.joined });
}));

/* ---------- admin ---------- */
const adminOnly = (req, res, next) =>
  req.session.admin ? next() : req.path === '/api/admin/rows' ? res.sendStatus(401) : res.redirect('/admin/login');

app.post('/api/admin/login', wrap(async (req, res) => {
  const p = E('ADMIN_PASSWORD'), u = E('ADMIN_USERNAME', 'admin');
  const b = req.body || {};
  const okU = safeEq(b.username || '', u);
  const okP = !!p && safeEq(b.password || '', p);
  if (okU && okP) { req.session.admin = 1; return res.redirect('/admin'); }
  await new Promise((r) => setTimeout(r, 2000));
  res.redirect('/admin/login?e=1');
}));
app.get('/api/admin/logout', (req, res) => { req.session = null; res.redirect('/admin/login'); });

async function rows(a) {
  const w = ['1=1'], v = [];
  if (a.s) {
    w.push('(name ilike ? or whatsapp ilike ? or phone ilike ? or email ilike ? or id ilike ? or txn ilike ? or txn_ref ilike ?)');
    for (let k = 0; k < 7; k++) v.push('%' + a.s + '%');
  }
  if (a.id) { w.push('id ilike ?'); v.push('%' + String(a.id).trim() + '%'); }
  if (a.from) { w.push('left(created,10)>=?'); v.push(a.from); }
  if (a.to) { w.push('left(created,10)<=?'); v.push(a.to); }
  return q(`select * from reg where ${w.join(' and ')} order by created desc`, v);
}

app.get('/api/admin/rows', adminOnly, wrap(async (req, res) => {
  res.json({ rows: await rows(req.query), F });
}));

function pdfTable(head, data) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 20 });
  const colW = [90, 110, 60, 170, 120, 170, 90]; // fits A4 landscape (842pt) minus margins
  const x0 = 20, rh = 16;
  let y = 20;
  const line = (cells, bold) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#000');
    let x = x0;
    cells.forEach((c, k) => {
      doc.lineWidth(0.3).strokeColor('#888').rect(x, y, colW[k], rh).stroke();
      doc.text(String(c), x + 3, y + 4, { width: colW[k] - 6, height: rh - 4, lineBreak: false, ellipsis: true });
      x += colW[k];
    });
    y += rh;
  };
  line(head, true);
  for (const row of data) {
    if (y + rh > doc.page.height - 20) { doc.addPage(); y = 20; line(head, true); }
    line(row, false);
  }
  return pdfToBuffer(doc);
}

app.get('/api/admin/export/:kind', adminOnly, wrap(async (req, res) => {
  const head = ['id', 'created', 'status', 'txn', ...Object.keys(F)];
  const data = (await rows(req.query)).map((r) => head.map((k) => String(r[k] ?? '')));
  let buf, kind = req.params.kind;
  if (kind === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet('Sheet1');
    s.addRow(head);
    data.forEach((row) => s.addRow(row));
    buf = Buffer.from(await wb.xlsx.writeBuffer());
  } else {
    kind = 'pdf';
    const cols = ['id', 'created', 'status', 'name', 'whatsapp', 'email', 'city'];
    buf = await pdfTable(cols, data.map((d) => cols.map((k) => d[head.indexOf(k)].slice(0, 28))));
  }
  res.set({
    'Content-Type': kind === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf',
    'Content-Disposition': `attachment; filename="jm-registrations.${kind}"`,
  }).send(buf);
}));

app.get('/api/admin/badge/:i', adminOnly, wrap(async (req, res) => {
  const r = await get(req.params.i);
  if (r.status !== 'PAID') throw new HttpError(403);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${r.id}.pdf"` }).send(await badge(r));
}));

app.post('/api/admin/:action/:i', adminOnly, wrap(async (req, res) => {
  const { action, i } = req.params;
  const r = await get(i);
  let m;
  if (action === 'mail') m = r.status === 'PAID' && (await mail(r, true)) ? 'Mail sent' : 'Mail not sent. Check payment status and SMTP settings.';
  else if (action === 'approve' && r.status === 'VERIFY') { await paid(i, r.txn_ref); m = 'Payment approved'; }
  else { await check(r); m = 'Status: ' + (await get(i)).status; }
  res.redirect('/admin?view=badges&s=' + encodeURIComponent(i) + '&msg=' + encodeURIComponent(m));
}));

/* ---------- local run only: serve the static pages (Vercel serves them itself) ---------- */
if (require.main === module) {
  const PUB = path.join(__dirname, 'public');
  for (const p of ['pay', 'demo', 'done', 'p']) app.get(`/${p}/:i`, (req, res) => res.sendFile(path.join(PUB, p + '.html')));
  app.use(express.static(PUB, { extensions: ['html'] }));
}

/* ---------- errors ---------- */
app.use((req, res) => res.status(404).type('text').send('Not found'));
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).type('text').send(err.status === 403 ? 'Forbidden' : 'Not found');
  console.error(err);
  res.status(500).type('text').send('Something went wrong. Please try again.');
});

module.exports = app;
if (require.main === module) app.listen(process.env.PORT || 5000, () => console.log('http://localhost:' + (process.env.PORT || 5000)));
