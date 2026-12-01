const express = require("express");
const serverless = require("serverless-http");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const nodemailer = require("nodemailer");

// ==============================================================================
// Configuration & Schedule Constants (5 days x 13 slots, 8:00 AM - 7:25 PM)
// ==============================================================================
const SECRET_KEY = process.env.SECRET_KEY || "schedulesync-production-jwt-key-2026";
const JWT_EXPIRES_IN = "7d";

const DAYS = ["MON", "TUE", "WED", "THU", "FRI"];
const DAYS_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const TIME_SLOTS = [
  "08:00", "08:55", "09:50", "10:45", "11:40", "12:35",
  "Lunch",
  "14:00", "14:55", "15:50", "16:45", "17:40", "18:35"
];
const TIME_RANGES = [
  "08:00 - 08:50", "08:55 - 09:45", "09:50 - 10:40", "10:45 - 11:35",
  "11:40 - 12:30", "12:35 - 13:25", "13:30 - 14:00", "14:00 - 14:50",
  "14:55 - 15:45", "15:50 - 16:40", "16:45 - 17:35", "17:40 - 18:30",
  "18:35 - 19:25"
];
const LUNCH_INDEX = 6;
const SLOTS_PER_DAY = TIME_SLOTS.length; // 13

const SLOT_CODES = [
  ["A1 / L1", "F1 / L2", "D1 / L3", "TB1 / L4", "TG1 / L5", "L6", "LUNCH", "A2 / L31", "F2 / L32", "D2 / L33", "TB2 / L34", "TG2 / L35", "L36"],
  ["B1 / L7", "G1 / L8", "E1 / L9", "TC1 / L10", "TAA1 / L11", "L12", "LUNCH", "B2 / L37", "G2 / L38", "E2 / L39", "TC2 / L40", "TAA2 / L41", "L42"],
  ["C1 / L13", "A1 / L14", "F1 / L15", "TD1 / L16", "TBB1 / L17", "L18", "LUNCH", "C2 / L43", "A2 / L44", "F2 / L45", "TD2 / L46", "TBB2 / L47", "L48"],
  ["D1 / L19", "B1 / L20", "G1 / L21", "TE1 / L22", "TCC1 / L23", "L24", "LUNCH", "D2 / L49", "B2 / L50", "G2 / L51", "TE2 / L52", "TCC2 / L53", "L54"],
  ["E1 / L25", "C1 / L26", "TA1 / L27", "TF1 / L28", "TDD1 / L29", "L30", "LUNCH", "E2 / L55", "C2 / L56", "TA2 / L57", "TF2 / L58", "TDD2 / L59", "L60"]
];

// ==============================================================================
// PostgreSQL (Supabase) Connection Pool
// ==============================================================================
let pool = null;

function getPool() {
  if (!pool) {
    let dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
    if (!dbUrl) {
      throw new Error("DATABASE_URL environment variable is not set.");
    }
    if (dbUrl.startsWith("postgres://")) {
      dbUrl = "postgresql://" + dbUrl.slice("postgres://".length);
    }
    pool = new Pool({
      connectionString: dbUrl,
      ssl: { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000
    });
  }
  return pool;
}

async function queryOne(sql, params = []) {
  const { rows } = await getPool().query(sql, params);
  return rows[0] || null;
}

async function queryAll(sql, params = []) {
  const { rows } = await getPool().query(sql, params);
  return rows;
}

// ==============================================================================
// Auth Helpers & Middleware
// ==============================================================================
function createToken(user) {
  return jwt.sign(
    { sub: String(user.id), username: user.username },
    SECRET_KEY,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ detail: "Authentication token is missing." });
    }
    let payload;
    try {
      payload = jwt.verify(token, SECRET_KEY);
    } catch (_) {
      return res.status(401).json({ detail: "Invalid or expired authentication token." });
    }
    const userId = parseInt(payload.sub, 10);
    const user = await queryOne(
      "SELECT id, username, email, full_name, reg_no, campus, avatar_color, created_at FROM users WHERE id = $1",
      [userId]
    );
    if (!user) {
      return res.status(401).json({ detail: "User account does not exist." });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// ==============================================================================
// Heatmap Calculation Engine
// ==============================================================================
async function calculateHeatmapForUsers(userIds) {
  if (!userIds || userIds.length === 0) {
    return {
      days: DAYS,
      time_slots: TIME_SLOTS,
      time_ranges: TIME_RANGES,
      total_users: 0,
      users: [],
      grid: [],
      best_slots: []
    };
  }

  const uniqueIds = [...new Set(userIds.map((id) => parseInt(id, 10)).filter((n) => !Number.isNaN(n)))].sort((a, b) => a - b);
  if (uniqueIds.length === 0) {
    return { days: DAYS, time_slots: TIME_SLOTS, time_ranges: TIME_RANGES, total_users: 0, users: [], grid: [], best_slots: [] };
  }

  const users = await queryAll(
    "SELECT id, username, full_name, reg_no, avatar_color, campus FROM users WHERE id = ANY($1::int[]) ORDER BY full_name ASC",
    [uniqueIds]
  );
  const totalUsers = users.length;
  const userLookup = new Map(users.map((u) => [u.id, u]));

  const busyRecords = await queryAll(
    `SELECT u.id AS user_id, s.day_of_week, s.time_index
     FROM users u
     JOIN timetables t ON u.id = t.user_id AND t.is_active = 1
     JOIN timetable_slots s ON t.id = s.timetable_id
     WHERE u.id = ANY($1::int[]) AND s.is_busy = 1`,
    [uniqueIds]
  );

  const busyMap = Array.from({ length: 5 }, () => Array.from({ length: SLOTS_PER_DAY }, () => new Set()));
  for (const r of busyRecords) {
    if (r.day_of_week >= 0 && r.day_of_week < 5 && r.time_index >= 0 && r.time_index < SLOTS_PER_DAY) {
      busyMap[r.day_of_week][r.time_index].add(r.user_id);
    }
  }

  const grid = [];
  const bestSlots = [];

  for (let d = 0; d < 5; d++) {
    const dayRow = [];
    for (let t = 0; t < SLOTS_PER_DAY; t++) {
      const isLunch = t === LUNCH_INDEX;
      const busySet = busyMap[d][t];
      const busyUsers = [];
      for (const uid of busySet) {
        if (userLookup.has(uid)) busyUsers.push(userLookup.get(uid));
      }
      const freeUsers = users.filter((u) => !busySet.has(u.id));
      const freeCount = freeUsers.length;
      const busyCount = busyUsers.length;
      const freeRatio = totalUsers > 0 ? freeCount / totalUsers : 1.0;

      let statusClass = "mostly-busy";
      if (isLunch) statusClass = "lunch";
      else if (freeCount === totalUsers) statusClass = "all-free";
      else if (busyCount === totalUsers) statusClass = "all-busy";
      else if (freeRatio >= 0.6) statusClass = "mostly-free";

      dayRow.push({
        day_index: d,
        day_name: DAYS[d],
        time_index: t,
        time_label: TIME_SLOTS[t],
        time_range: TIME_RANGES[t],
        is_lunch: isLunch,
        free_count: freeCount,
        busy_count: busyCount,
        total_users: totalUsers,
        free_percentage: Math.round(freeRatio * 1000) / 10,
        status_class: statusClass,
        free_users: freeUsers,
        busy_users: busyUsers
      });

      if (!isLunch && freeCount === totalUsers && totalUsers > 0) {
        bestSlots.push({
          day: DAYS_FULL[d],
          day_short: DAYS[d],
          time_range: TIME_RANGES[t],
          free_count: freeCount,
          total_users: totalUsers
        });
      }
    }
    grid.push(dayRow);
  }

  return {
    days: DAYS,
    time_slots: TIME_SLOTS,
    time_ranges: TIME_RANGES,
    total_users: totalUsers,
    users,
    grid,
    best_slots: bestSlots
  };
}

// ==============================================================================
// Express Router
// ==============================================================================
const router = express.Router();

router.get("/health", async (req, res, next) => {
  try {
    const row = await queryOne("SELECT COUNT(*)::int AS user_count FROM users");
    res.json({ status: "ok", database: "postgresql", users: row ? row.user_count : 0 });
  } catch (err) {
    res.status(500).json({ status: "error", database: "postgresql", detail: err.message });
  }
});

// --- AUTH ---
router.post("/auth/register", async (req, res, next) => {
  const client = await getPool().connect();
  try {
    const { username, email, password, full_name, reg_no, campus, avatar_color } = req.body || {};
    if (!username || username.trim().length < 3) {
      return res.status(400).json({ detail: "Username must be at least 3 characters." });
    }
    if (!email || !email.includes("@")) {
      return res.status(400).json({ detail: "Please enter a valid email address." });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ detail: "Password must be at least 6 characters." });
    }
    if (!full_name || full_name.trim().length < 2) {
      return res.status(400).json({ detail: "Full name is required." });
    }

    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanRegNo = reg_no ? reg_no.trim() : null;

    const existing = await client.query(
      "SELECT id, username, email FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)",
      [cleanUsername, cleanEmail]
    );
    if (existing.rows.length > 0) {
      const hit = existing.rows[0];
      if (hit.username.toLowerCase() === cleanUsername.toLowerCase()) {
        return res.status(400).json({ detail: "Username is already taken." });
      }
      return res.status(400).json({ detail: "Email is already registered." });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    await client.query("BEGIN");
    const userRes = await client.query(
      `INSERT INTO users (username, email, password_hash, full_name, reg_no, campus, avatar_color)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, username, email, full_name, reg_no, campus, avatar_color`,
      [cleanUsername, cleanEmail, passwordHash, full_name.trim(), cleanRegNo, campus || "VIT Chennai", avatar_color || "#2563eb"]
    );
    const user = userRes.rows[0];

    const ttRes = await client.query(
      `INSERT INTO timetables (user_id, semester, title, is_active)
       VALUES ($1, 'Winter Semester 2026', 'My Academic Schedule', 1)
       RETURNING id`,
      [user.id]
    );
    const timetableId = ttRes.rows[0].id;

    // Batch insert all 65 slots (5 days x 13 slots)
    const values = [];
    const placeholders = [];
    let p = 1;
    for (let d = 0; d < 5; d++) {
      for (let t = 0; t < SLOTS_PER_DAY; t++) {
        placeholders.push(`($${p++}, $${p++}, $${p++}, 0, $${p++})`);
        values.push(timetableId, d, t, SLOT_CODES[d][t]);
      }
    }
    await client.query(
      `INSERT INTO timetable_slots (timetable_id, day_of_week, time_index, is_busy, slot_code) VALUES ${placeholders.join(", ")}`,
      values
    );
    await client.query("COMMIT");

    const token = createToken(user);
    res.json({
      message: "User registered successfully.",
      access_token: token,
      token_type: "bearer",
      user
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err.code === "23505") {
      return res.status(400).json({ detail: "Username, email, or registration number already exists." });
    }
    next(err);
  } finally {
    client.release();
  }
});

router.post("/auth/login", async (req, res, next) => {
  try {
    const { username_or_email, password } = req.body || {};
    if (!username_or_email || !password) {
      return res.status(400).json({ detail: "Username/email and password are required." });
    }
    const identifier = username_or_email.trim();
    const user = await queryOne(
      "SELECT * FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)",
      [identifier, identifier]
    );
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ detail: "Invalid username/email or password." });
    }
    const token = createToken(user);
    res.json({
      message: "Login successful.",
      access_token: token,
      token_type: "bearer",
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        reg_no: user.reg_no,
        campus: user.campus,
        avatar_color: user.avatar_color
      }
    });
  } catch (err) {
    next(err);
  }
});

router.get("/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.put("/auth/profile", requireAuth, async (req, res, next) => {
  try {
    const { full_name, reg_no, campus, avatar_color } = req.body || {};
    const fields = [];
    const params = [];
    let idx = 1;
    if (full_name !== undefined) { fields.push(`full_name = $${idx++}`); params.push(full_name); }
    if (reg_no !== undefined) { fields.push(`reg_no = $${idx++}`); params.push(reg_no); }
    if (campus !== undefined) { fields.push(`campus = $${idx++}`); params.push(campus); }
    if (avatar_color !== undefined) { fields.push(`avatar_color = $${idx++}`); params.push(avatar_color); }

    if (fields.length > 0) {
      params.push(req.user.id);
      await getPool().query(`UPDATE users SET ${fields.join(", ")} WHERE id = $${idx}`, params);
    }
    const updated = await queryOne(
      "SELECT id, username, email, full_name, reg_no, campus, avatar_color FROM users WHERE id = $1",
      [req.user.id]
    );
    res.json({ message: "Profile updated.", user: updated });
  } catch (err) {
    next(err);
  }
});

router.put("/auth/password", requireAuth, async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body || {};
    if (!current_password || !new_password) {
      return res.status(400).json({ detail: "Current password and new password are required." });
    }
    if (new_password.length < 6) {
      return res.status(400).json({ detail: "New password must be at least 6 characters." });
    }

    const user = await queryOne("SELECT id, password_hash FROM users WHERE id = $1", [req.user.id]);
    if (!user || !(await bcrypt.compare(current_password, user.password_hash))) {
      return res.status(400).json({ detail: "Current password is incorrect." });
    }

    const newHash = await bcrypt.hash(new_password, 10);
    await getPool().query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, req.user.id]);
    res.json({ message: "Password updated successfully." });
  } catch (err) {
    next(err);
  }
});

async function sendPasswordResetEmail(toEmail, fullName, resetUrl) {
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0f1624; color: #f8fafc; border-radius: 12px;">
      <h2 style="margin-top: 0; color: #38bdf8;">ScheduleSync Password Reset</h2>
      <p>Hi ${fullName || "there"},</p>
      <p>We received a request to reset your ScheduleSync password. Click the button below to choose a new password (valid for 30 minutes):</p>
      <p style="margin: 24px 0;">
        <a href="${resetUrl}" style="display: inline-block; padding: 12px 24px; background: #2563eb; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold;">Reset Password</a>
      </p>
      <p style="font-size: 12px; color: #94a3b8;">If you didn't request this, you can safely ignore this email.</p>
    </div>
  `;

  if (process.env.RESEND_API_KEY) {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || "ScheduleSync <onboarding@resend.dev>",
        to: [toEmail],
        subject: "Reset your ScheduleSync password",
        html: htmlBody
      })
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Email provider error: ${errText}`);
    }
    return true;
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || "587", 10),
      secure: process.env.SMTP_SECURE === "true",
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || process.env.SMTP_USER,
      to: toEmail,
      subject: "Reset your ScheduleSync password",
      html: htmlBody
    });
    return true;
  }

  return false;
}

router.post("/auth/forgot-password", async (req, res, next) => {
  try {
    const email = (req.body?.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return res.status(400).json({ detail: "Please enter a valid email address." });
    }

    const emailConfigured = Boolean(
      process.env.RESEND_API_KEY || (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
    );
    if (!emailConfigured) {
      return res.status(503).json({
        detail: "Password reset email is not configured on this server yet. Ask the admin to set RESEND_API_KEY or SMTP environment variables."
      });
    }

    const user = await queryOne(
      "SELECT id, email, full_name, password_hash FROM users WHERE LOWER(email) = LOWER($1)",
      [email]
    );

    if (user) {
      const resetToken = jwt.sign(
        { sub: String(user.id), purpose: "password_reset" },
        SECRET_KEY + user.password_hash,
        { expiresIn: "30m" }
      );
      const origin = req.headers.origin || process.env.URL || "https://vitschedulesync.netlify.app";
      const resetUrl = `${origin.replace(/\/$/, "")}/?reset_token=${encodeURIComponent(resetToken)}`;
      await sendPasswordResetEmail(user.email, user.full_name, resetUrl);
    }

    res.json({
      message: "If an account with that email exists, a password reset link has been sent."
    });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/reset-password", async (req, res, next) => {
  try {
    const { token, new_password } = req.body || {};
    if (!token || !new_password) {
      return res.status(400).json({ detail: "Reset token and new password are required." });
    }
    if (new_password.length < 6) {
      return res.status(400).json({ detail: "Password must be at least 6 characters." });
    }

    const decoded = jwt.decode(token);
    if (!decoded || !decoded.sub || decoded.purpose !== "password_reset") {
      return res.status(400).json({ detail: "Invalid or expired reset link." });
    }

    const user = await queryOne("SELECT id, password_hash FROM users WHERE id = $1", [parseInt(decoded.sub, 10)]);
    if (!user) {
      return res.status(400).json({ detail: "Invalid or expired reset link." });
    }

    try {
      jwt.verify(token, SECRET_KEY + user.password_hash);
    } catch (_) {
      return res.status(400).json({ detail: "Reset link has expired or has already been used." });
    }

    const newHash = await bcrypt.hash(new_password, 10);
    await getPool().query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, user.id]);
    res.json({ message: "Password reset successful. You can now log in." });
  } catch (err) {
    next(err);
  }
});

// --- TIMETABLE ---
router.get("/timetable/my-slots", requireAuth, async (req, res, next) => {
  try {
    let tt = await queryOne("SELECT * FROM timetables WHERE user_id = $1 AND is_active = 1", [req.user.id]);
    if (!tt) {
      tt = await queryOne(
        "INSERT INTO timetables (user_id, semester, title, is_active) VALUES ($1, 'Winter Semester 2026', 'My Academic Schedule', 1) RETURNING *",
        [req.user.id]
      );
    }

    const slots = await queryAll(
      "SELECT id, day_of_week, time_index, is_busy, slot_code, course_name FROM timetable_slots WHERE timetable_id = $1 ORDER BY day_of_week, time_index",
      [tt.id]
    );

    const matrix = Array.from({ length: 5 }, () => Array(SLOTS_PER_DAY).fill(0));
    const slotDetails = Array.from({ length: 5 }, (_, d) =>
      Array.from({ length: SLOTS_PER_DAY }, (_, t) => ({
        day_of_week: d,
        time_index: t,
        is_busy: 0,
        slot_code: SLOT_CODES[d][t],
        course_name: null
      }))
    );

    for (const s of slots) {
      if (s.day_of_week >= 0 && s.day_of_week < 5 && s.time_index >= 0 && s.time_index < SLOTS_PER_DAY) {
        matrix[s.day_of_week][s.time_index] = s.is_busy;
        slotDetails[s.day_of_week][s.time_index] = {
          day_of_week: s.day_of_week,
          time_index: s.time_index,
          is_busy: s.is_busy,
          slot_code: s.slot_code || SLOT_CODES[s.day_of_week][s.time_index],
          course_name: s.course_name
        };
      }
    }

    res.json({
      timetable: tt,
      days: DAYS,
      time_slots: TIME_SLOTS,
      time_ranges: TIME_RANGES,
      lunch_index: LUNCH_INDEX,
      matrix,
      slot_details: slotDetails
    });
  } catch (err) {
    next(err);
  }
});

router.post("/timetable/update-slots", requireAuth, async (req, res, next) => {
  const client = await getPool().connect();
  try {
    const { slots = [], semester = "Winter Semester 2026", title = "My Academic Schedule" } = req.body || {};

    let ttRes = await client.query("SELECT id FROM timetables WHERE user_id = $1 AND is_active = 1", [req.user.id]);
    let timetableId;
    if (ttRes.rows.length === 0) {
      const ins = await client.query(
        "INSERT INTO timetables (user_id, semester, title, is_active) VALUES ($1, $2, $3, 1) RETURNING id",
        [req.user.id, semester, title]
      );
      timetableId = ins.rows[0].id;
    } else {
      timetableId = ttRes.rows[0].id;
    }

    await client.query("BEGIN");
    await client.query(
      "UPDATE timetables SET semester = $1, title = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
      [semester, title, timetableId]
    );

    const validSlots = slots.filter(
      (s) => s.day_of_week >= 0 && s.day_of_week < 5 && s.time_index >= 0 && s.time_index < SLOTS_PER_DAY
    );

    if (validSlots.length > 0) {
      const values = [];
      const placeholders = [];
      let p = 1;
      for (const s of validSlots) {
        placeholders.push(`($${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++})`);
        values.push(
          timetableId,
          s.day_of_week,
          s.time_index,
          s.is_busy ? 1 : 0,
          s.slot_code || SLOT_CODES[s.day_of_week][s.time_index],
          s.course_name || null
        );
      }
      await client.query(
        `INSERT INTO timetable_slots (timetable_id, day_of_week, time_index, is_busy, slot_code, course_name)
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (timetable_id, day_of_week, time_index) DO UPDATE SET
           is_busy = EXCLUDED.is_busy,
           slot_code = EXCLUDED.slot_code,
           course_name = EXCLUDED.course_name`,
        values
      );
    }

    await client.query("COMMIT");
    res.json({ message: "Timetable slots saved successfully." });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

router.post("/timetable/clear-slots", requireAuth, async (req, res, next) => {
  try {
    const tt = await queryOne("SELECT id FROM timetables WHERE user_id = $1 AND is_active = 1", [req.user.id]);
    if (tt) {
      await getPool().query("UPDATE timetable_slots SET is_busy = 0, course_name = NULL WHERE timetable_id = $1", [tt.id]);
    }
    res.json({ message: "All slots cleared (marked free)." });
  } catch (err) {
    next(err);
  }
});

// --- FRIENDS ---
router.get("/friends", requireAuth, async (req, res, next) => {
  try {
    const friends = await queryAll(
      `SELECT friendship_id, friend_id AS id, friend_username AS username,
              friend_full_name AS full_name, friend_reg_no AS reg_no,
              friend_campus AS campus, friend_avatar_color AS avatar_color, friendship_date
       FROM v_user_friends WHERE user_id = $1 ORDER BY friend_full_name ASC`,
      [req.user.id]
    );
    const incoming = await queryAll(
      `SELECT f.id AS request_id, u.id AS sender_id, u.username, u.full_name, u.reg_no, u.avatar_color, f.created_at
       FROM friendships f JOIN users u ON f.sender_id = u.id
       WHERE f.receiver_id = $1 AND f.status = 'pending' ORDER BY f.created_at DESC`,
      [req.user.id]
    );
    const outgoing = await queryAll(
      `SELECT f.id AS request_id, u.id AS receiver_id, u.username, u.full_name, u.reg_no, f.created_at
       FROM friendships f JOIN users u ON f.receiver_id = u.id
       WHERE f.sender_id = $1 AND f.status = 'pending' ORDER BY f.created_at DESC`,
      [req.user.id]
    );
    res.json({ friends, incoming_requests: incoming, outgoing_requests: outgoing, total_friends: friends.length });
  } catch (err) {
    next(err);
  }
});

router.get("/friends/search", requireAuth, async (req, res, next) => {
  try {
    const q = (req.query.q || "").trim();
    if (q.length < 2) return res.status(400).json({ detail: "Search query must be at least 2 characters." });
    const pattern = `%${q}%`;
    const candidates = await queryAll(
      `SELECT id, username, full_name, reg_no, campus, avatar_color
       FROM users WHERE id != $1 AND (username ILIKE $2 OR full_name ILIKE $2 OR reg_no ILIKE $2)
       LIMIT 20`,
      [req.user.id, pattern]
    );

    const results = [];
    for (const cand of candidates) {
      const rel = await queryOne(
        `SELECT id, sender_id, receiver_id, status FROM friendships
         WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1)`,
        [req.user.id, cand.id]
      );
      let statusText = "none";
      if (rel) {
        if (rel.status === "accepted") statusText = "friend";
        else if (rel.status === "pending" && rel.sender_id === req.user.id) statusText = "pending_sent";
        else if (rel.status === "pending" && rel.receiver_id === req.user.id) statusText = "pending_received";
      }
      results.push({ ...cand, friendship_status: statusText, friendship_id: rel ? rel.id : null });
    }
    res.json({ results });
  } catch (err) {
    next(err);
  }
});

router.post("/friends/request", requireAuth, async (req, res, next) => {
  try {
    const targetId = parseInt(req.body?.target_user_id, 10);
    if (!targetId || targetId === req.user.id) {
      return res.status(400).json({ detail: "Invalid target user." });
    }
    const target = await queryOne("SELECT id, full_name FROM users WHERE id = $1", [targetId]);
    if (!target) return res.status(404).json({ detail: "Target user not found." });

    const existing = await queryOne(
      "SELECT id, status FROM friendships WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1)",
      [req.user.id, targetId]
    );
    if (existing) {
      if (existing.status === "accepted") return res.status(400).json({ detail: "You are already friends with this user." });
      if (existing.status === "pending") return res.status(400).json({ detail: "A friend request is already pending." });
      await getPool().query(
        "UPDATE friendships SET status = 'pending', sender_id = $1, receiver_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
        [req.user.id, targetId, existing.id]
      );
      return res.json({ message: `Friend request sent to ${target.full_name}.`, request_id: existing.id });
    }

    const inserted = await queryOne(
      "INSERT INTO friendships (sender_id, receiver_id, status) VALUES ($1, $2, 'pending') RETURNING id",
      [req.user.id, targetId]
    );
    res.json({ message: `Friend request sent to ${target.full_name}.`, request_id: inserted.id });
  } catch (err) {
    next(err);
  }
});

router.post("/friends/respond", requireAuth, async (req, res, next) => {
  try {
    const { friendship_id, action } = req.body || {};
    if (!["accepted", "rejected"].includes(action)) {
      return res.status(400).json({ detail: "Action must be 'accepted' or 'rejected'." });
    }
    const fr = await queryOne("SELECT * FROM friendships WHERE id = $1 AND receiver_id = $2", [friendship_id, req.user.id]);
    if (!fr) return res.status(404).json({ detail: "Friend request not found or unauthorized." });

    if (action === "accepted") {
      await getPool().query("UPDATE friendships SET status = 'accepted', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [friendship_id]);
      return res.json({ message: "Friend request accepted!" });
    }
    await getPool().query("DELETE FROM friendships WHERE id = $1", [friendship_id]);
    res.json({ message: "Friend request declined." });
  } catch (err) {
    next(err);
  }
});

router.delete("/friends/:friendId", requireAuth, async (req, res, next) => {
  try {
    const friendId = parseInt(req.params.friendId, 10);
    const result = await getPool().query(
      "DELETE FROM friendships WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1)",
      [req.user.id, friendId]
    );
    if (result.rowCount === 0) return res.status(404).json({ detail: "Friendship record not found." });
    res.json({ message: "Friend removed." });
  } catch (err) {
    next(err);
  }
});

// --- GROUPS ---
router.get("/groups", requireAuth, async (req, res, next) => {
  try {
    const groups = await queryAll(
      `SELECT g.id, g.name, g.description, g.invite_code, g.created_by, g.created_at, gm.role AS my_role,
              (SELECT COUNT(*)::int FROM group_members gm2 WHERE gm2.group_id = g.id) AS member_count
       FROM groups g JOIN group_members gm ON g.id = gm.group_id
       WHERE gm.user_id = $1 ORDER BY g.created_at DESC`,
      [req.user.id]
    );
    res.json({ groups });
  } catch (err) {
    next(err);
  }
});

async function handleCreateGroupRoute(req, res, next) {
  const client = await getPool().connect();
  try {
    const { name, description } = req.body || {};
    if (!name || name.trim().length < 2) {
      return res.status(400).json({ detail: "Group name must be at least 2 characters." });
    }
    const inviteCode = crypto.randomBytes(3).toString("hex").toUpperCase();

    await client.query("BEGIN");
    const gRes = await client.query(
      "INSERT INTO groups (name, description, created_by, invite_code) VALUES ($1, $2, $3, $4) RETURNING *",
      [name.trim(), description || null, req.user.id, inviteCode]
    );
    const group = gRes.rows[0];
    await client.query(
      "INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'admin')",
      [group.id, req.user.id]
    );
    await client.query("COMMIT");

    res.json({ message: `Group '${group.name}' created.`, group });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

router.post("/groups", requireAuth, handleCreateGroupRoute);
router.post("/groups/create", requireAuth, handleCreateGroupRoute);

router.post("/groups/join", requireAuth, async (req, res, next) => {
  try {
    const code = (req.body?.invite_code || "").trim().toUpperCase();
    const group = await queryOne("SELECT * FROM groups WHERE invite_code = $1", [code]);
    if (!group) return res.status(404).json({ detail: "Invalid invite code. Group not found." });

    const existing = await queryOne("SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2", [group.id, req.user.id]);
    if (existing) return res.status(400).json({ detail: "You are already a member of this group." });

    await getPool().query("INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'member')", [group.id, req.user.id]);
    res.json({ message: `Joined group '${group.name}'!`, group });
  } catch (err) {
    next(err);
  }
});

router.get("/groups/:groupId", requireAuth, async (req, res, next) => {
  try {
    const groupId = parseInt(req.params.groupId, 10);
    const isMember = await queryOne("SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2", [groupId, req.user.id]);
    if (!isMember) return res.status(403).json({ detail: "You do not have access to this group." });

    const group = await queryOne("SELECT * FROM groups WHERE id = $1", [groupId]);
    const members = await queryAll(
      `SELECT user_id AS id, username, full_name, reg_no, campus, avatar_color, role, joined_at
       FROM v_group_members_details WHERE group_id = $1 ORDER BY role ASC, full_name ASC`,
      [groupId]
    );
    res.json({ group, members });
  } catch (err) {
    next(err);
  }
});

router.get("/groups/:groupId/heatmap", requireAuth, async (req, res, next) => {
  try {
    const groupId = parseInt(req.params.groupId, 10);
    const isMember = await queryOne("SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2", [groupId, req.user.id]);
    if (!isMember) return res.status(403).json({ detail: "You must be a member of this group to view its heatmap." });

    const group = await queryOne("SELECT id, name, description, invite_code FROM groups WHERE id = $1", [groupId]);
    const memberRows = await queryAll("SELECT user_id FROM group_members WHERE group_id = $1", [groupId]);
    const heatmap = await calculateHeatmapForUsers(memberRows.map((m) => m.user_id));
    heatmap.group = group;
    res.json(heatmap);
  } catch (err) {
    next(err);
  }
});

router.delete("/groups/:groupId/leave", requireAuth, async (req, res, next) => {
  try {
    const groupId = parseInt(req.params.groupId, 10);
    const group = await queryOne("SELECT created_by FROM groups WHERE id = $1", [groupId]);
    if (!group) return res.status(404).json({ detail: "Group not found." });

    await getPool().query("DELETE FROM group_members WHERE group_id = $1 AND user_id = $2", [groupId, req.user.id]);
    const remaining = await queryOne("SELECT COUNT(*)::int AS cnt FROM group_members WHERE group_id = $1", [groupId]);
    if (!remaining || remaining.cnt === 0) {
      await getPool().query("DELETE FROM groups WHERE id = $1", [groupId]);
    }
    res.json({ message: "Left group successfully." });
  } catch (err) {
    next(err);
  }
});

// --- COMPARE ---
router.get("/compare", requireAuth, async (req, res, next) => {
  try {
    const rawIds = String(req.query.user_ids || "");
    const idList = rawIds.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => !Number.isNaN(n));
    if (!idList.includes(req.user.id)) idList.push(req.user.id);
    if (idList.length < 2) {
      return res.status(400).json({ detail: "Select at least one other friend or peer to compare." });
    }
    const heatmap = await calculateHeatmapForUsers(idList);
    res.json(heatmap);
  } catch (err) {
    next(err);
  }
});

// --- SHARE ---
router.post("/share/create", requireAuth, async (req, res, next) => {
  try {
    const { title = "Group Free Time Heatmap", group_id = null, user_id = null, expires_in_days = 30 } = req.body || {};
    const token = crypto.randomBytes(8).toString("base64url");
    const expiresAt = new Date(Date.now() + (expires_in_days || 30) * 86400 * 1000).toISOString();

    await getPool().query(
      "INSERT INTO share_links (token, title, user_id, group_id, created_by, expires_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [token, title, user_id, group_id || null, req.user.id, expiresAt]
    );
    res.json({ message: "Share link created.", token, share_url: `/share/${token}`, expires_at: expiresAt });
  } catch (err) {
    next(err);
  }
});

router.get("/share/:token", async (req, res, next) => {
  try {
    const link = await queryOne("SELECT * FROM share_links WHERE token = $1", [req.params.token]);
    if (!link) return res.status(404).json({ detail: "Share link is invalid or has expired." });

    let userIds = [];
    if (link.group_id) {
      const members = await queryAll("SELECT user_id FROM group_members WHERE group_id = $1", [link.group_id]);
      userIds = members.map((m) => m.user_id);
    } else if (link.user_id) {
      userIds = [link.user_id];
    } else {
      userIds = [link.created_by];
    }

    const heatmap = await calculateHeatmapForUsers(userIds);
    heatmap.title = link.title;
    heatmap.is_shared_view = true;
    res.json(heatmap);
  } catch (err) {
    next(err);
  }
});

// ==============================================================================
// Express App & Serverless Export
// ==============================================================================
const app = express();
app.use(express.json({ limit: "2mb" }));

app.use("/api", router);
app.use("/.netlify/functions/api", router);
app.use("/", router);

app.use((err, req, res, next) => {
  console.error("API Error:", err);
  res.status(500).json({ detail: `Server error: ${err.message || "Unexpected error"}` });
});

module.exports.app = app;
module.exports.handler = serverless(app);
