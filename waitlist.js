'use strict';
/* Danh sach cho (waitlist) cua trang gioi thieu - luu vao PostgreSQL qua DATABASE_URL */
const express = require('express');
const { Pool } = require('pg');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

module.exports = function waitlist() {
  const router = express.Router();
  const url = process.env.DATABASE_URL;
  const pool = url ? new Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 5000 }) : null;
  if (pool) pool.on('error', e => console.error('waitlist db:', e.message));
  else console.warn('>> Thiếu DATABASE_URL: form đăng ký danh sách chờ đang tắt.');

  let ready = null; // tao bang mot lan; neu loi thi lan sau thu lai
  const ensureTable = () => ready || (ready = pool.query(`CREATE TABLE IF NOT EXISTS waitlist_signups (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`).catch(e => { ready = null; throw e; }));

  const hits = new Map();
  setInterval(() => hits.clear(), 15 * 6e4).unref();

  router.post('/', async (req, res) => {
    const n = (hits.get(req.ip) || 0) + 1;
    hits.set(req.ip, n);
    if (n > 10) return res.status(429).json({ error: 'Bạn đã gửi quá nhiều lần. Vui lòng thử lại sau ít phút.' });
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (email.length > 254 || !EMAIL_RE.test(email)) return res.status(400).json({ error: 'Email chưa đúng định dạng.' });
    if (!pool) return res.status(503).json({ error: 'Danh sách chờ chưa được cấu hình (thiếu DATABASE_URL).' });
    try {
      await ensureTable();
      await pool.query('INSERT INTO waitlist_signups (email) VALUES ($1) ON CONFLICT (email) DO NOTHING', [email]);
      res.json({ ok: true }); // trung email cung tra ve nhu nhau de khong lo ai da dang ky
    } catch (e) {
      console.error('waitlist:', e.message);
      res.status(503).json({ error: 'Chưa lưu được email. Vui lòng thử lại sau.' });
    }
  });
  return router;
};
