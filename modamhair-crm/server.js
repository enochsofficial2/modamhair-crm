const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');
const XLSX = require('xlsx');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

// DB 초기화
const db = new Database('./db/modamhair.db');

// 테이블 생성
db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    customer_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    personal_consent INTEGER NOT NULL DEFAULT 0,
    marketing_consent INTEGER NOT NULL DEFAULT 0,
    my_referral_code TEXT UNIQUE NOT NULL,
    referred_by_code TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    memo TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS coupons (
    coupon_id INTEGER PRIMARY KEY AUTOINCREMENT,
    coupon_code TEXT UNIQUE NOT NULL,
    customer_id INTEGER NOT NULL,
    status TEXT DEFAULT 'issued',
    issued_at TEXT DEFAULT (datetime('now', 'localtime')),
    used_at TEXT,
    expired_at TEXT DEFAULT (date('now', '+30 days', 'localtime')),
    FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
  );

  CREATE TABLE IF NOT EXISTS referrals (
    referral_id INTEGER PRIMARY KEY AUTOINCREMENT,
    referrer_customer_id INTEGER NOT NULL,
    referred_customer_id INTEGER NOT NULL,
    coupon_id INTEGER,
    reward_status TEXT DEFAULT 'pending',
    reward_point INTEGER DEFAULT 5000,
    level INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    confirmed_at TEXT,
    FOREIGN KEY (referrer_customer_id) REFERENCES customers(customer_id),
    FOREIGN KEY (referred_customer_id) REFERENCES customers(customer_id)
  );

  CREATE TABLE IF NOT EXISTS points (
    point_id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    point_type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    reason TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
  );
`);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/admin', express.static(path.join(__dirname, 'admin')));

// 추천코드 생성
function generateReferralCode(name) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const prefix = name.substring(0, 2);
  return `${prefix}${suffix}`;
}

// 쿠폰번호 생성
function generateCouponCode() {
  const now = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MD-${now}-${rand}`;
}

// ====== 고객 API ======

// 쿠폰 발급 (고객 등록)
app.post('/api/register', (req, res) => {
  const { name, phone, personal_consent, marketing_consent, referred_by_code } = req.body;

  if (!name || !phone || !personal_consent) {
    return res.status(400).json({ success: false, message: '필수 항목을 입력해주세요.' });
  }

  const phoneClean = phone.replace(/[^0-9]/g, '');

  // 중복 확인
  const existing = db.prepare('SELECT * FROM customers WHERE phone = ?').get(phoneClean);
  if (existing) {
    // 기존 고객 쿠폰 조회
    const coupon = db.prepare('SELECT * FROM coupons WHERE customer_id = ? ORDER BY coupon_id DESC LIMIT 1').get(existing.customer_id);
    return res.json({
      success: true,
      already: true,
      customer: existing,
      coupon
    });
  }

  // 추천인 확인
  let referrer = null;
  if (referred_by_code) {
    referrer = db.prepare('SELECT * FROM customers WHERE my_referral_code = ?').get(referred_by_code.trim().toUpperCase());
    if (!referrer) {
      return res.status(400).json({ success: false, message: '유효하지 않은 추천인 코드입니다.' });
    }
  }

  const myReferralCode = generateReferralCode(name).toUpperCase();
  const couponCode = generateCouponCode();
  const expiredAt = new Date();
  expiredAt.setDate(expiredAt.getDate() + 30);
  const expiredAtStr = expiredAt.toISOString().split('T')[0];

  const insertCustomer = db.prepare(`
    INSERT INTO customers (name, phone, personal_consent, marketing_consent, my_referral_code, referred_by_code)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertCoupon = db.prepare(`
    INSERT INTO coupons (coupon_code, customer_id, expired_at) VALUES (?, ?, ?)
  `);

  const insertReferral = db.prepare(`
    INSERT INTO referrals (referrer_customer_id, referred_customer_id, coupon_id, reward_point, level)
    VALUES (?, ?, ?, 5000, 1)
  `);

  // 2단계 추천 보너스 - 추천인의 추천인에게도 1000P
  const insertReferral2 = db.prepare(`
    INSERT INTO referrals (referrer_customer_id, referred_customer_id, coupon_id, reward_point, level)
    VALUES (?, ?, ?, 1000, 2)
  `);

  const transaction = db.transaction(() => {
    const customerResult = insertCustomer.run(name, phoneClean, personal_consent ? 1 : 0, marketing_consent ? 1 : 0, myReferralCode, referred_by_code ? referred_by_code.trim().toUpperCase() : null);
    const customerId = customerResult.lastInsertRowid;

    const couponResult = insertCoupon.run(couponCode, customerId, expiredAtStr);
    const couponId = couponResult.lastInsertRowid;

    if (referrer) {
      insertReferral.run(referrer.customer_id, customerId, couponId);

      // 2단계: 추천인의 추천인 찾기
      if (referrer.referred_by_code) {
        const referrer2 = db.prepare('SELECT * FROM customers WHERE my_referral_code = ?').get(referrer.referred_by_code);
        if (referrer2) {
          insertReferral2.run(referrer2.customer_id, customerId, couponId);
        }
      }
    }

    return { customerId, couponId };
  });

  try {
    const result = transaction();
    const customer = db.prepare('SELECT * FROM customers WHERE customer_id = ?').get(result.customerId);
    const coupon = db.prepare('SELECT * FROM coupons WHERE coupon_id = ?').get(result.couponId);

    res.json({ success: true, customer, coupon });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

// 전화번호로 고객 조회
app.get('/api/customer/:phone', (req, res) => {
  const phone = req.params.phone.replace(/[^0-9]/g, '');
  const customer = db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone);
  if (!customer) return res.status(404).json({ success: false, message: '고객을 찾을 수 없습니다.' });

  const coupon = db.prepare('SELECT * FROM coupons WHERE customer_id = ? ORDER BY coupon_id DESC LIMIT 1').get(customer.customer_id);
  const points = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM points WHERE customer_id = ?').get(customer.customer_id);
  const referrals = db.prepare(`
    SELECT r.*, c.name as referred_name, c.phone as referred_phone, cp.status as coupon_status
    FROM referrals r
    JOIN customers c ON r.referred_customer_id = c.customer_id
    LEFT JOIN coupons cp ON r.coupon_id = cp.coupon_id
    WHERE r.referrer_customer_id = ? AND r.level = 1
  `).all(customer.customer_id);

  res.json({ success: true, customer, coupon, totalPoints: points.total, referrals });
});

// ====== 관리자 API ======

// 관리자 로그인
app.post('/api/admin/login', (req, res) => {
  const { password } = req.body;
  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'modamhair2024';
  if (password === ADMIN_PASSWORD) {
    res.json({ success: true, token: 'admin-token-modamhair' });
  } else {
    res.status(401).json({ success: false, message: '비밀번호가 틀렸습니다.' });
  }
});

// 대시보드 통계
app.get('/api/admin/dashboard', (req, res) => {
  const totalIssued = db.prepare('SELECT COUNT(*) as cnt FROM coupons').get().cnt;
  const todayIssued = db.prepare("SELECT COUNT(*) as cnt FROM coupons WHERE date(issued_at) = date('now', 'localtime')").get().cnt;
  const totalUsed = db.prepare("SELECT COUNT(*) as cnt FROM coupons WHERE status = 'used'").get().cnt;
  const totalReferrals = db.prepare("SELECT COUNT(*) as cnt FROM referrals WHERE level = 1").get().cnt;
  const totalCustomers = db.prepare('SELECT COUNT(*) as cnt FROM customers').get().cnt;
  const marketingConsent = db.prepare('SELECT COUNT(*) as cnt FROM customers WHERE marketing_consent = 1').get().cnt;
  const pendingPoints = db.prepare("SELECT COALESCE(SUM(reward_point), 0) as total FROM referrals WHERE reward_status = 'pending'").get().total;

  const top10 = db.prepare(`
    SELECT c.name, c.phone, c.my_referral_code,
      COUNT(r.referral_id) as referral_count,
      SUM(CASE WHEN r.reward_status = 'confirmed' THEN r.reward_point ELSE 0 END) as total_points
    FROM customers c
    LEFT JOIN referrals r ON c.customer_id = r.referrer_customer_id AND r.level = 1
    GROUP BY c.customer_id
    ORDER BY referral_count DESC
    LIMIT 10
  `).all();

  res.json({ success: true, stats: { totalIssued, todayIssued, totalUsed, totalReferrals, totalCustomers, marketingConsent, pendingPoints }, top10 });
});

// 고객 목록
app.get('/api/admin/customers', (req, res) => {
  const { search, page = 1 } = req.query;
  const limit = 50;
  const offset = (page - 1) * limit;

  let query = `
    SELECT c.*,
      cp.coupon_code, cp.status as coupon_status, cp.issued_at as coupon_issued_at, cp.used_at as coupon_used_at, cp.expired_at,
      COALESCE((SELECT SUM(amount) FROM points WHERE customer_id = c.customer_id), 0) as total_points,
      (SELECT COUNT(*) FROM referrals WHERE referrer_customer_id = c.customer_id AND level = 1) as referral_count
    FROM customers c
    LEFT JOIN coupons cp ON cp.customer_id = c.customer_id AND cp.coupon_id = (
      SELECT MAX(coupon_id) FROM coupons WHERE customer_id = c.customer_id
    )
  `;

  if (search) {
    query += ` WHERE c.name LIKE '%${search}%' OR c.phone LIKE '%${search}%'`;
  }

  query += ` ORDER BY c.created_at DESC LIMIT ${limit} OFFSET ${offset}`;

  const customers = db.prepare(query).all();
  const total = db.prepare('SELECT COUNT(*) as cnt FROM customers').get().cnt;

  res.json({ success: true, customers, total, page: parseInt(page) });
});

// 쿠폰 사용 처리
app.post('/api/admin/coupon/use/:couponCode', (req, res) => {
  const coupon = db.prepare('SELECT * FROM coupons WHERE coupon_code = ?').get(req.params.couponCode);
  if (!coupon) return res.status(404).json({ success: false, message: '쿠폰을 찾을 수 없습니다.' });
  if (coupon.status === 'used') return res.status(400).json({ success: false, message: '이미 사용된 쿠폰입니다.' });

  const updateCoupon = db.prepare("UPDATE coupons SET status = 'used', used_at = datetime('now','localtime') WHERE coupon_code = ?");
  const confirmReferral = db.prepare(`
    UPDATE referrals SET reward_status = 'confirmed', confirmed_at = datetime('now','localtime') WHERE coupon_id = ?
  `);
  const insertPoint = db.prepare(`
    INSERT INTO points (customer_id, point_type, amount, reason) VALUES (?, 'earn', ?, ?)
  `);

  const transaction = db.transaction(() => {
    updateCoupon.run(req.params.couponCode);

    const referrals = db.prepare('SELECT * FROM referrals WHERE coupon_id = ?').all(coupon.coupon_id);
    for (const r of referrals) {
      confirmReferral.run(coupon.coupon_id);
      insertPoint.run(r.referrer_customer_id, r.reward_point, r.level === 1 ? '추천 보상' : '2단계 추천 보너스');
    }
  });

  try {
    transaction();
    res.json({ success: true, message: '쿠폰 사용 처리 완료. 추천인에게 포인트가 적립되었습니다.' });
  } catch (err) {
    res.status(500).json({ success: false, message: '처리 중 오류가 발생했습니다.' });
  }
});

// 쿠폰 사용 취소
app.post('/api/admin/coupon/cancel/:couponCode', (req, res) => {
  const coupon = db.prepare('SELECT * FROM coupons WHERE coupon_code = ?').get(req.params.couponCode);
  if (!coupon) return res.status(404).json({ success: false, message: '쿠폰을 찾을 수 없습니다.' });

  db.prepare("UPDATE coupons SET status = 'issued', used_at = NULL WHERE coupon_code = ?").run(req.params.couponCode);
  db.prepare("UPDATE referrals SET reward_status = 'pending', confirmed_at = NULL WHERE coupon_id = ?").run(coupon.coupon_id);
  db.prepare("DELETE FROM points WHERE reason IN ('추천 보상','2단계 추천 보너스') AND created_at >= (SELECT used_at FROM coupons WHERE coupon_id = ?)").run(coupon.coupon_id);

  res.json({ success: true, message: '쿠폰 사용이 취소되었습니다.' });
});

// 추천인 목록
app.get('/api/admin/referrals', (req, res) => {
  const referrers = db.prepare(`
    SELECT c.customer_id, c.name, c.phone, c.my_referral_code,
      COUNT(r.referral_id) as total_referred,
      SUM(CASE WHEN r.reward_status = 'confirmed' THEN 1 ELSE 0 END) as confirmed_count,
      COALESCE((SELECT SUM(amount) FROM points WHERE customer_id = c.customer_id), 0) as total_points
    FROM customers c
    LEFT JOIN referrals r ON c.customer_id = r.referrer_customer_id AND r.level = 1
    GROUP BY c.customer_id
    HAVING total_referred > 0
    ORDER BY total_referred DESC
  `).all();

  res.json({ success: true, referrers });
});

// 포인트 수동 지급/차감
app.post('/api/admin/points', (req, res) => {
  const { customer_id, amount, reason, type } = req.body;
  db.prepare('INSERT INTO points (customer_id, point_type, amount, reason) VALUES (?, ?, ?, ?)').run(customer_id, type, amount, reason);
  res.json({ success: true, message: '포인트가 처리되었습니다.' });
});

// 메모 저장
app.post('/api/admin/customer/memo', (req, res) => {
  const { customer_id, memo } = req.body;
  db.prepare('UPDATE customers SET memo = ? WHERE customer_id = ?').run(memo, customer_id);
  res.json({ success: true });
});

// 엑셀 다운로드
app.get('/api/admin/export', (req, res) => {
  const customers = db.prepare(`
    SELECT
      c.customer_id as '번호',
      c.name as '이름',
      c.phone as '전화번호',
      c.created_at as '가입일',
      cp.coupon_code as '쿠폰번호',
      CASE cp.status WHEN 'used' THEN '사용완료' WHEN 'issued' THEN '미사용' ELSE '만료' END as '쿠폰상태',
      cp.used_at as '사용일',
      c.referred_by_code as '입력한추천코드',
      c.my_referral_code as '내추천코드',
      CASE c.personal_consent WHEN 1 THEN '동의' ELSE '미동의' END as '개인정보동의',
      CASE c.marketing_consent WHEN 1 THEN '동의' ELSE '미동의' END as '마케팅동의',
      COALESCE((SELECT SUM(amount) FROM points WHERE customer_id = c.customer_id), 0) as '누적포인트',
      (SELECT COUNT(*) FROM referrals WHERE referrer_customer_id = c.customer_id AND level = 1) as '추천인수',
      c.memo as '메모'
    FROM customers c
    LEFT JOIN coupons cp ON cp.customer_id = c.customer_id AND cp.coupon_id = (
      SELECT MAX(coupon_id) FROM coupons WHERE customer_id = c.customer_id
    )
    ORDER BY c.created_at DESC
  `).all();

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(customers);

  // 컬럼 너비 자동 설정
  ws['!cols'] = [
    { wch: 6 }, { wch: 10 }, { wch: 14 }, { wch: 20 }, { wch: 20 },
    { wch: 8 }, { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 8 },
    { wch: 8 }, { wch: 10 }, { wch: 8 }, { wch: 20 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, '고객DB');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Disposition', `attachment; filename="modamhair_${new Date().toISOString().slice(0,10)}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.listen(PORT, () => {
  console.log(`✅ 모담헤어 서버 실행 중: http://localhost:${PORT}`);
  console.log(`👤 관리자 페이지: http://localhost:${PORT}/admin`);
});
