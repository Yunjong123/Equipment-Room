// server/config.ts
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const demo = env.DEMO_MODE === "true" || !production && env.DEMO_MODE !== "false";
  const dataDir = path.resolve(env.DATA_DIR || (env.VERCEL === "1" ? "/tmp/equipment-room" : ".data"));
  const port = Number(env.PORT || 3001);
  const origin = env.APP_ORIGIN || "http://127.0.0.1:5173";
  const timeZone = env.CLUB_TIME_ZONE || "America/New_York";
  const trustProxyHops = Number(env.TRUST_PROXY_HOPS || 0);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT is invalid.");
  if (![0, 1].includes(trustProxyHops)) throw new Error("TRUST_PROXY_HOPS must be 0 or 1.");
  if (new URL(origin).origin !== origin) throw new Error("APP_ORIGIN must be an origin without a path.");
  new Intl.DateTimeFormat("en-US", { timeZone });
  if (production && demo) throw new Error("Demo accounts are disabled in production.");
  if (production && !env.DATABASE_URL) throw new Error("Production requires DATABASE_URL.");
  if (production && !origin.startsWith("https://")) throw new Error("Production requires an HTTPS APP_ORIGIN.");
  mkdirSync(dataDir, { recursive: true });
  let secret = env.SESSION_SECRET || "";
  if (!secret && !production) {
    const secretFile = path.join(dataDir, "session-secret");
    try {
      secret = readFileSync(secretFile, "utf8");
    } catch {
      secret = randomBytes(48).toString("base64url");
      try {
        writeFileSync(secretFile, secret, { flag: "wx", mode: 384 });
      } catch {
        secret = readFileSync(secretFile, "utf8");
      }
    }
  }
  if (secret.length < 32) throw new Error("SESSION_SECRET must contain at least 32 characters.");
  return {
    production,
    port,
    origin,
    timeZone,
    dataDir,
    sessionSecret: secret,
    trustProxyHops,
    host: env.HOST || "127.0.0.1",
    clubName: env.CLUB_NAME || "Northside Media Club",
    demo,
    allowSignup: env.ALLOW_SIGNUP === "true" || !production && env.ALLOW_SIGNUP !== "false",
    databaseUrl: env.DATABASE_URL,
    ssl: env.DB_SSL === "true" ? {
      rejectUnauthorized: true,
      ...env.DB_SSL_CA_FILE ? { ca: readFileSync(env.DB_SSL_CA_FILE, "utf8") } : {}
    } : false
  };
}

// server/db.ts
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import path2 from "node:path";
pg.types.setTypeParser(1082, (value) => value);
async function openDatabase(config2) {
  if (config2.databaseUrl) {
    const pool = new pg.Pool({ connectionString: config2.databaseUrl, ssl: config2.ssl, max: 10 });
    const wrap = (client) => ({
      async query(text2, values = []) {
        const result = await client.query(text2, values);
        return { rows: result.rows };
      }
    });
    return {
      ...wrap(pool),
      async transaction(work) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const value = await work(wrap(client));
          await client.query("COMMIT");
          return value;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end()
    };
  }
  const db2 = new PGlite({
    dataDir: config2.dataDir === ":memory:" ? "memory://" : path2.join(config2.dataDir, "postgres"),
    parsers: { 1082: (value) => value }
  });
  await db2.waitReady;
  let tail = Promise.resolve();
  const exclusive = (work) => {
    const next = tail.then(work);
    tail = next.then(() => void 0, () => void 0);
    return next;
  };
  return {
    query: (text2, values = []) => exclusive(() => db2.query(text2, values)),
    transaction: (work) => exclusive(() => db2.transaction(async (tx) => work({
      query: (text2, values = []) => tx.query(text2, values)
    }))),
    close: () => exclusive(() => db2.close())
  };
}
function sqlState(error) {
  return error && typeof error === "object" && "code" in error ? String(error.code) : void 0;
}

// server/app.ts
import express from "express";
import session2 from "express-session";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { z as z2, ZodError } from "zod";
import path4 from "node:path";
import { randomUUID as randomUUID7 } from "node:crypto";

// server/session-store.ts
import session from "express-session";
var SqlSessionStore = class extends session.Store {
  constructor(db2) {
    super();
    this.db = db2;
  }
  get(sid, done) {
    this.db.query(
      "SELECT sess FROM sessions WHERE sid=$1 AND expires_at > now()",
      [sid]
    ).then(
      ({ rows }) => done(null, rows[0]?.sess || null),
      done
    );
  }
  set(sid, value, done = () => {
  }) {
    const expiry = value.cookie.expires ? new Date(value.cookie.expires) : new Date(Date.now() + 12 * 60 * 60 * 1e3);
    this.db.query(
      `INSERT INTO sessions (sid,sess,expires_at) VALUES ($1,$2::jsonb,$3)
      ON CONFLICT (sid) DO UPDATE SET sess=excluded.sess,expires_at=excluded.expires_at`,
      [sid, JSON.stringify(value), expiry]
    ).then(
      () => done(),
      done
    );
  }
  destroy(sid, done = () => {
  }) {
    this.db.query("DELETE FROM sessions WHERE sid=$1", [sid]).then(() => done(), done);
  }
  touch(sid, value, done = () => {
  }) {
    const expiry = value.cookie.expires ? new Date(value.cookie.expires) : new Date(Date.now() + 12 * 60 * 60 * 1e3);
    this.db.query("UPDATE sessions SET expires_at=$2 WHERE sid=$1", [sid, expiry]).then(
      () => done(),
      done
    );
  }
};

// server/auth.ts
import { randomBytes as randomBytes3, randomUUID, timingSafeEqual as timingSafeEqual2 } from "node:crypto";

// shared/domain.ts
var CATEGORIES = ["camera", "audio", "lighting", "support", "projector", "accessory"];
var MAX_LOAN_DAYS = 7;
var BOOKING_HORIZON_DAYS = 90;
var MAX_PHOTOS = 3;
var MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
var DAY = 864e5;
var DomainError = class extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "DomainError";
  }
};
function fail(status, code, message) {
  throw new DomainError(status, code, message);
}
function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T12:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}
function addDays(date2, count) {
  if (!isDate(date2) || !Number.isInteger(count)) throw new Error("Invalid date arithmetic.");
  return new Date(Date.parse(`${date2}T12:00:00Z`) + count * DAY).toISOString().slice(0, 10);
}
function clubToday(timeZone, now = /* @__PURE__ */ new Date()) {
  const parts = new Intl.DateTimeFormat(
    "en-US",
    {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }
  ).formatToParts(now);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function validateDates(start, end, today) {
  if (!isDate(start) || !isDate(end)) fail(422, "INVALID_DATES", "Choose valid calendar dates.");
  if (start < today) fail(422, "PAST_DATE", "A reservation cannot start in the past.");
  if (end < start) fail(422, "INVALID_DATES", "The return date must be on or after pickup.");
  if (end > addDays(today, BOOKING_HORIZON_DAYS)) {
    fail(422, "DATE_TOO_FAR", `Reserve within the next ${BOOKING_HORIZON_DAYS} days.`);
  }
  if (end > addDays(start, MAX_LOAN_DAYS - 1)) {
    fail(422, "LOAN_TOO_LONG", `A loan can cover up to ${MAX_LOAN_DAYS} calendar days.`);
  }
  const days = [];
  for (let date2 = start; date2 <= end; date2 = addDays(date2, 1)) days.push(date2);
  return days;
}
function assertVersion(expected, current) {
  if (expected !== current) {
    fail(409, "VERSION_CONFLICT", "This record changed in another window. Reload before trying again.");
  }
}
function assertCanReserve(input) {
  if (input.condition !== "ready") fail(409, "NOT_READY", "This item is not accepting reservations.");
  if (input.overdue) fail(409, "OVERDUE_ITEM", "This item has an overdue loan. Staff must check it first.");
  if (input.openIssues > 0) fail(409, "OPEN_ISSUE", "This item has an unresolved condition report.");
}
function assertBookingAction(input) {
  const { action, status, role, start, today } = input;
  if (action === "cancel") {
    if (status !== "reserved") fail(409, "INVALID_STATE", "Only a reservation can be cancelled.");
    if (role !== "staff" && start < today) {
      fail(409, "PICKUP_MISSED", "Contact staff about a missed pickup.");
    }
    return "cancelled";
  }
  if (role !== "staff") fail(403, "STAFF_REQUIRED", "Only staff can perform this action.");
  if (action === "checkout") {
    if (status !== "reserved") fail(409, "INVALID_STATE", "This reservation cannot be checked out.");
    if (start !== today) fail(409, "PICKUP_DATE", "Check out equipment on its scheduled pickup date.");
    if (input.condition !== "ready" || input.openIssues > 0) {
      fail(409, "NOT_READY", "Resolve condition reports and mark the item ready before checkout.");
    }
    if (input.anotherLoan) fail(409, "STILL_OUT", "The previous borrower has not returned this item.");
    return "checked_out";
  }
  if (action === "return") {
    if (status !== "checked_out") fail(409, "INVALID_STATE", "Only checked-out equipment can be returned.");
    return "returned";
  }
  if (status !== "reserved" || start > today) {
    fail(409, "INVALID_STATE", "Mark a missed pickup on or after its scheduled date.");
  }
  return "no_show";
}
function assertRetirement(condition, hasCommitments) {
  if (condition === "retired" && hasCommitments) {
    fail(
      409,
      "ACTIVE_BOOKINGS",
      "Cancel upcoming reservations and finish the current loan before retiring this item."
    );
  }
}
function sameReservation(existing, incoming) {
  return existing.equipment_id === incoming.equipmentId && existing.start_date === incoming.startDate && existing.end_date === incoming.endDate && existing.purpose === incoming.purpose;
}

// server/passwords.ts
import { randomBytes as randomBytes2, scrypt, timingSafeEqual } from "node:crypto";
function derive(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      }
    );
  });
}
async function hashPassword(password) {
  const salt = randomBytes2(16).toString("hex");
  return `scrypt-v1:${salt}:${(await derive(password, salt)).toString("hex")}`;
}
async function verifyPassword(password, stored) {
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt-v1" || !/^[a-f0-9]{32}$/.test(salt || "") || !/^[a-f0-9]{128}$/.test(hash || "")) return false;
  return timingSafeEqual(await derive(password, salt), Buffer.from(hash, "hex"));
}

// shared/validation.ts
import { z } from "zod";
var text = (max) => z.string().trim().min(1).max(max);
var uuid = z.string().uuid();
var date = z.string().refine(isDate, "Use a valid date.");
var version = z.number().int().positive();
var loginInput = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128)
}).strict();
var registerInput = loginInput.extend({
  name: text(80),
  password: z.string().min(12, "Use at least 12 characters.").max(128)
});
var equipmentInput = z.object({
  assetTag: text(30).regex(/^[A-Z0-9][A-Z0-9-]*$/, "Use uppercase letters, numbers, and hyphens."),
  name: text(100),
  category: z.enum(CATEGORIES),
  description: z.string().trim().max(2e3),
  location: text(120),
  condition: z.enum(["ready", "maintenance", "retired"]),
  conditionNotes: z.string().trim().max(1e3)
}).strict().refine(
  (value) => value.condition === "ready" || value.conditionNotes.length > 0,
  {
    message: "Add a reason for maintenance or retirement.",
    path: ["conditionNotes"]
  }
);
var equipmentUpdateInput = z.object({
  ...equipmentInput.shape,
  expectedVersion: version
}).strict().refine(
  (value) => value.condition === "ready" || value.conditionNotes.length > 0,
  {
    message: "Add a reason for maintenance or retirement.",
    path: ["conditionNotes"]
  }
);
var reservationInput = z.object({
  equipmentId: uuid,
  startDate: date,
  endDate: date,
  purpose: text(500),
  requestId: uuid
}).strict();
var actionInput = z.object({
  expectedVersion: version,
  notes: z.string().trim().max(1e3).default(""),
  returnCondition: z.enum(["ready", "maintenance"]).optional()
}).strict();
var issueInput = z.object({
  equipmentId: uuid,
  bookingId: uuid.optional(),
  description: text(2e3),
  requestId: uuid
}).strict();
var resolveInput = z.object({ expectedVersion: version, resolution: text(2e3) }).strict();

// server/auth.ts
function csrfToken(req) {
  return req.session.csrfToken ||= randomBytes3(32).toString("hex");
}
var csrfGuard = (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const expected = req.session.csrfToken;
  const actual = req.get("X-CSRF-Token");
  if (!expected || !actual || !/^[a-f0-9]{64}$/.test(actual) || actual.length !== expected.length || !timingSafeEqual2(Buffer.from(actual), Buffer.from(expected))) {
    return next(new ErrorWithStatus(403, "CSRF_INVALID", "Your session changed. Sign in if prompted, then try again."));
  }
  next();
};
var ErrorWithStatus = class extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
function loadUser(db2) {
  return async (req, _res, next) => {
    try {
      if (req.session.userId) {
        const result = await db2.query(
          "SELECT id,email,name,role FROM users WHERE id=$1 AND active=true",
          [req.session.userId]
        );
        req.user = result.rows[0];
        if (!req.user) delete req.session.userId;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
var requireUser = (req, _res, next) => {
  if (!req.user) return next(new ErrorWithStatus(401, "LOGIN_REQUIRED", "Sign in to continue."));
  next();
};
var requireStaff = (req, _res, next) => {
  if (req.user?.role !== "staff") return next(new ErrorWithStatus(403, "STAFF_REQUIRED", "Staff access is required."));
  next();
};
async function beginSession(req, userId) {
  await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
  req.session.userId = userId;
  csrfToken(req);
  await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
}
function authHandlers(db2, allowSignup) {
  let dummyHash;
  return {
    login: (async (req, res) => {
      const input = loginInput.parse(req.body);
      const { rows } = await db2.query(
        "SELECT id,email,name,role,password_hash,active FROM users WHERE email=$1",
        [input.email]
      );
      const row = rows[0];
      dummyHash ||= hashPassword(randomBytes3(32).toString("hex"));
      const valid = await verifyPassword(input.password, row?.password_hash || await dummyHash);
      if (!valid || !row?.active) fail(401, "INVALID_LOGIN", "The email or password is incorrect.");
      await beginSession(req, row.id);
      const { id, email, name, role } = row;
      res.json({ user: { id, email, name, role }, csrfToken: csrfToken(req) });
    }),
    register: (async (req, res) => {
      if (!allowSignup) fail(403, "SIGNUP_CLOSED", "Registration is closed. Contact the club staff.");
      const input = registerInput.parse(req.body);
      const password = await hashPassword(input.password);
      const user = { id: randomUUID(), email: input.email, name: input.name, role: "member" };
      const result = await db2.query(
        `INSERT INTO users (id,email,name,role,password_hash)
        VALUES ($1,$2,$3,'member',$4) ON CONFLICT (email) DO NOTHING RETURNING id`,
        [user.id, user.email, user.name, password]
      );
      if (!result.rows.length) fail(409, "ACCOUNT_EXISTS", "This account cannot be registered. Try signing in.");
      await beginSession(req, user.id);
      res.status(201).json({ user, csrfToken: csrfToken(req) });
    }),
    logout: (async (req, res) => {
      await new Promise((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
      res.clearCookie("equipment.sid", { path: "/" }).status(204).end();
    })
  };
}

// server/services/equipment.ts
import { randomUUID as randomUUID3 } from "node:crypto";

// server/services/common.ts
import { randomUUID as randomUUID2 } from "node:crypto";
async function lockEquipment(tx, id) {
  const { rows } = await tx.query("SELECT * FROM equipment WHERE id=$1 FOR UPDATE", [id]);
  if (!rows[0]) fail(404, "NOT_FOUND", "Equipment was not found.");
  return rows[0];
}
async function lockBooking(tx, id, user) {
  const lookup = await tx.query("SELECT * FROM bookings WHERE id=$1", [id]);
  const found = lookup.rows[0];
  if (!found || user.role !== "staff" && found.user_id !== user.id) fail(404, "NOT_FOUND", "Reservation was not found.");
  const equipment = await lockEquipment(tx, found.equipment_id);
  const { rows } = await tx.query("SELECT * FROM bookings WHERE id=$1 FOR UPDATE", [id]);
  return { booking: rows[0], equipment };
}
async function event(tx, actor, equipment, action, details = {}, booking = null) {
  await tx.query(
    `INSERT INTO audit_events (id,actor_id,equipment_id,booking_id,action,details)
    VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [randomUUID2(), actor, equipment, booking, action, JSON.stringify(details)]
  );
}
async function openIssueCount(tx, equipment) {
  const { rows } = await tx.query(
    "SELECT count(*)::int AS count FROM issues WHERE equipment_id=$1 AND status='open'",
    [equipment]
  );
  return rows[0].count;
}

// server/services/equipment.ts
var selectEquipment = `SELECT e.*,
  (SELECT p.id FROM photos p WHERE p.equipment_id=e.id AND p.issue_id IS NULL ORDER BY p.created_at,p.id LIMIT 1) AS cover_photo_id,
  (SELECT count(*)::int FROM issues i WHERE i.equipment_id=e.id AND i.status='open') AS open_issues,
  EXISTS(SELECT 1 FROM bookings b WHERE b.equipment_id=e.id AND b.status='checked_out') AS checked_out,
  EXISTS(SELECT 1 FROM bookings b WHERE b.equipment_id=e.id AND b.status='checked_out' AND b.end_date < $1::date) AS overdue
  FROM equipment e`;
async function listEquipment(db2, today, input) {
  const values = [today];
  const conditions = ["true"];
  if (!input.includeRetired) conditions.push("e.condition <> 'retired'");
  if (input.q) {
    values.push(`%${input.q.replace(/[\\%_]/g, "\\$&")}%`);
    conditions.push(`(e.name ILIKE $${values.length} OR e.asset_tag ILIKE $${values.length})`);
  }
  if (input.category) {
    values.push(input.category);
    conditions.push(`e.category=$${values.length}`);
  }
  if (input.start && input.end) {
    values.push(input.start, input.end);
    const start = values.length - 1;
    conditions.push(`e.condition='ready'
      AND NOT EXISTS(SELECT 1 FROM booking_days d WHERE d.equipment_id=e.id AND d.day BETWEEN $${start}::date AND $${start + 1}::date)
      AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.equipment_id=e.id AND b.status='checked_out' AND b.end_date < $1::date)
      AND NOT EXISTS(SELECT 1 FROM issues i WHERE i.equipment_id=e.id AND i.status='open')`);
  }
  values.push((input.page - 1) * 24);
  const { rows } = await db2.query(
    `${selectEquipment} WHERE ${conditions.join(" AND ")}
    ORDER BY e.name,e.asset_tag LIMIT 25 OFFSET $${values.length}`,
    values
  );
  return { items: rows.slice(0, 24), hasMore: rows.length > 24 };
}
async function equipmentDetails(db2, id, today, user) {
  const { rows } = await db2.query(`${selectEquipment} WHERE e.id=$2`, [today, id]);
  const equipment = rows[0];
  if (!equipment) fail(404, "NOT_FOUND", "Equipment was not found.");
  const photos = await db2.query(
    "SELECT id,equipment_id,issue_id,created_at FROM photos WHERE equipment_id=$1 AND issue_id IS NULL ORDER BY created_at,id",
    [id]
  );
  const dates = await db2.query(
    `SELECT day AS start_date,day AS end_date
    FROM booking_days WHERE equipment_id=$1 AND day >= $2::date ORDER BY day`,
    [id, today]
  );
  const history = user.role === "staff" ? await db2.query(
    `SELECT a.id,a.action,a.details,a.created_at,u.name AS actor_name FROM audit_events a
        JOIN users u ON u.id=a.actor_id WHERE a.equipment_id=$1 ORDER BY a.created_at DESC,a.id LIMIT 50`,
    [id]
  ) : { rows: [] };
  return { equipment, photos: photos.rows, reservedDates: dates.rows, events: history.rows };
}
async function createEquipment(db2, user, input) {
  const id = randomUUID3();
  await db2.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO equipment (id,asset_tag,name,category,description,location,condition,condition_notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        id,
        input.assetTag,
        input.name,
        input.category,
        input.description,
        input.location,
        input.condition,
        input.conditionNotes
      ]
    );
    await event(tx, user.id, id, "equipment_created", { assetTag: input.assetTag });
  });
  return { id };
}
async function updateEquipment(db2, user, id, today, input) {
  await db2.transaction(async (tx) => {
    const equipment = await lockEquipment(tx, id);
    assertVersion(input.expectedVersion, equipment.version);
    const checkedOut = await tx.query(`SELECT id FROM bookings WHERE equipment_id=$1 AND status='checked_out'`, [id]);
    if (checkedOut.rows.length && input.condition !== equipment.condition) {
      fail(409, "STILL_OUT", "Record the condition when this item is returned.");
    }
    const commitments = await tx.query(
      `SELECT id FROM bookings WHERE equipment_id=$1
      AND (status='checked_out' OR (status='reserved' AND end_date >= $2::date)) LIMIT 1`,
      [id, today]
    );
    assertRetirement(input.condition, commitments.rows.length > 0);
    if (input.condition === "ready" && equipment.condition !== "ready" && await openIssueCount(tx, id) > 0) {
      fail(409, "OPEN_ISSUE", "Resolve open condition reports before marking the item ready.");
    }
    await tx.query(
      `UPDATE equipment SET asset_tag=$2,name=$3,category=$4,description=$5,location=$6,
      condition=$7,condition_notes=$8,version=version+1,updated_at=now() WHERE id=$1`,
      [
        id,
        input.assetTag,
        input.name,
        input.category,
        input.description,
        input.location,
        input.condition,
        input.conditionNotes
      ]
    );
    await event(
      tx,
      user.id,
      id,
      "equipment_updated",
      {
        condition: input.condition,
        previousCondition: equipment.condition,
        notes: input.conditionNotes
      }
    );
  });
  return { id };
}

// server/services/bookings.ts
import { randomUUID as randomUUID4 } from "node:crypto";
var selectBooking = `SELECT b.*,e.name AS equipment_name,e.asset_tag,e.condition AS equipment_condition,
  u.name AS borrower_name,u.email AS borrower_email,
  (b.status='checked_out' AND b.end_date < $1::date) AS overdue,
  (b.status='reserved' AND (e.condition <> 'ready'
    OR EXISTS(SELECT 1 FROM issues i WHERE i.equipment_id=e.id AND i.status='open')
    OR EXISTS(SELECT 1 FROM bookings other WHERE other.equipment_id=e.id AND other.status='checked_out' AND other.end_date < $1::date))) AS blocked
  FROM bookings b JOIN equipment e ON e.id=b.equipment_id JOIN users u ON u.id=b.user_id`;
async function listBookings(db2, user, today, input) {
  const values = [today];
  const conditions = ["true"];
  if (!input.staff || user.role !== "staff") {
    values.push(user.id);
    conditions.push(`b.user_id=$${values.length}`);
  }
  if (input.status) {
    values.push(input.status);
    conditions.push(`b.status=$${values.length}`);
  }
  if (input.date) {
    values.push(input.date);
    conditions.push(`b.start_date <= $${values.length}::date AND b.end_date >= $${values.length}::date`);
  }
  if (input.overdue) conditions.push(`b.status='checked_out' AND b.end_date < $1::date`);
  values.push((input.page - 1) * 25);
  const { rows } = await db2.query(
    `${selectBooking} WHERE ${conditions.join(" AND ")}
    ORDER BY b.created_at DESC,b.id LIMIT 26 OFFSET $${values.length}`,
    values
  );
  return { items: rows.slice(0, 25), hasMore: rows.length > 25 };
}
async function bookingDetails(db2, user, today, id) {
  const { rows } = await db2.query(`${selectBooking} WHERE b.id=$2`, [today, id]);
  const booking = rows[0];
  if (!booking || user.role !== "staff" && booking.user_id !== user.id) fail(404, "NOT_FOUND", "Reservation was not found.");
  const events = await db2.query(
    `SELECT a.id,a.action,a.details,a.created_at,u.name AS actor_name
    FROM audit_events a JOIN users u ON u.id=a.actor_id WHERE a.booking_id=$1 ORDER BY a.created_at,a.id`,
    [id]
  );
  return { booking, events: events.rows };
}
async function reserve(db2, user, today, input) {
  return db2.transaction(async (tx) => {
    const equipment = await lockEquipment(tx, input.equipmentId);
    const existing = await tx.query(
      "SELECT * FROM bookings WHERE user_id=$1 AND request_id=$2",
      [user.id, input.requestId]
    );
    if (existing.rows[0]) {
      if (!sameReservation(existing.rows[0], input)) fail(409, "REQUEST_REUSED", "This request ID belongs to different reservation details.");
      return { id: existing.rows[0].id, repeated: true };
    }
    const days = validateDates(input.startDate, input.endDate, today);
    const overdue = await tx.query(
      `SELECT id FROM bookings WHERE equipment_id=$1 AND status='checked_out' AND end_date < $2::date`,
      [equipment.id, today]
    );
    assertCanReserve({
      condition: equipment.condition,
      overdue: overdue.rows.length > 0,
      openIssues: await openIssueCount(tx, equipment.id)
    });
    const conflict = await tx.query(
      `SELECT day FROM booking_days WHERE equipment_id=$1 AND day BETWEEN $2::date AND $3::date LIMIT 1`,
      [equipment.id, input.startDate, input.endDate]
    );
    if (conflict.rows.length) fail(
      409,
      "DATES_TAKEN",
      "This item was reserved for one or more selected dates. Choose other dates."
    );
    const id = randomUUID4();
    await tx.query(
      `INSERT INTO bookings (id,equipment_id,user_id,start_date,end_date,purpose,request_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, equipment.id, user.id, input.startDate, input.endDate, input.purpose, input.requestId]
    );
    for (const day of days) {
      await tx.query(
        "INSERT INTO booking_days (equipment_id,day,booking_id) VALUES ($1,$2,$3)",
        [equipment.id, day, id]
      );
    }
    await event(
      tx,
      user.id,
      equipment.id,
      "reservation_created",
      { startDate: input.startDate, endDate: input.endDate },
      id
    );
    return { id, repeated: false };
  });
}
async function changeBooking(db2, user, today, id, action, input) {
  await db2.transaction(async (tx) => {
    const { booking, equipment } = await lockBooking(tx, id, user);
    assertVersion(input.expectedVersion, booking.version);
    const other = await tx.query(
      `SELECT id FROM bookings WHERE equipment_id=$1 AND status='checked_out' AND id <> $2`,
      [equipment.id, id]
    );
    const next = assertBookingAction({
      action,
      status: booking.status,
      role: user.role,
      start: booking.start_date,
      end: booking.end_date,
      today,
      condition: equipment.condition,
      anotherLoan: other.rows.length > 0,
      openIssues: await openIssueCount(tx, equipment.id)
    });
    if (action === "return" && !input.returnCondition) fail(422, "RETURN_CONDITION", "Select the condition at return.");
    if ((input.returnCondition === "maintenance" || action === "cancel" && user.role === "staff" || action === "no-show") && !input.notes) {
      fail(422, "NOTES_REQUIRED", "Add a short reason before continuing.");
    }
    if (action === "return") {
      await tx.query(
        `UPDATE bookings SET status='returned',returned_at=now(),version=version+1 WHERE id=$1`,
        [id]
      );
      await tx.query("DELETE FROM booking_days WHERE booking_id=$1 AND day > $2::date", [id, today]);
      await tx.query(
        `UPDATE equipment SET condition=$2,condition_notes=$3,version=version+1,updated_at=now() WHERE id=$1`,
        [equipment.id, input.returnCondition, input.notes]
      );
      if (input.returnCondition === "maintenance") {
        await tx.query(
          `INSERT INTO issues (id,equipment_id,booking_id,reporter_id,request_id,description)
          VALUES ($1,$2,$3,$4,$5,$6)`,
          [randomUUID4(), equipment.id, id, user.id, randomUUID4(), input.notes]
        );
      }
    } else if (action === "checkout") {
      await tx.query(
        `UPDATE bookings SET status='checked_out',checked_out_at=now(),version=version+1 WHERE id=$1`,
        [id]
      );
    } else {
      await tx.query(
        `UPDATE bookings SET status=$2,cancellation_reason=$3,version=version+1 WHERE id=$1`,
        [id, next, input.notes]
      );
      await tx.query("DELETE FROM booking_days WHERE booking_id=$1", [id]);
    }
    await event(
      tx,
      user.id,
      equipment.id,
      `booking_${next}`,
      { notes: input.notes, returnCondition: input.returnCondition || null },
      id
    );
  });
  return { id };
}

// server/services/issues.ts
import { randomUUID as randomUUID5 } from "node:crypto";
async function assertIssueAccess(tx, user, id, writable = false) {
  const { rows } = await tx.query("SELECT * FROM issues WHERE id=$1", [id]);
  const issue = rows[0];
  if (!issue || user.role !== "staff" && issue.reporter_id !== user.id) fail(404, "NOT_FOUND", "Condition report was not found.");
  if (writable && issue.status !== "open") fail(409, "ISSUE_CLOSED", "This condition report is already resolved.");
  return issue;
}
async function listIssues(db2, user, input) {
  const conditions = ["true"];
  const values = [];
  if (user.role !== "staff") {
    values.push(user.id);
    conditions.push(`i.reporter_id=$${values.length}`);
  }
  if (input.status) {
    values.push(input.status);
    conditions.push(`i.status=$${values.length}`);
  }
  if (input.equipmentId) {
    values.push(input.equipmentId);
    conditions.push(`i.equipment_id=$${values.length}`);
  }
  values.push((input.page - 1) * 25);
  const { rows } = await db2.query(
    `SELECT i.*,u.name AS reporter_name,e.name AS equipment_name,e.asset_tag
    FROM issues i JOIN users u ON u.id=i.reporter_id JOIN equipment e ON e.id=i.equipment_id
    WHERE ${conditions.join(" AND ")} ORDER BY i.created_at DESC,i.id LIMIT 26 OFFSET $${values.length}`,
    values
  );
  const items = rows.slice(0, 25);
  if (items.length) {
    const photos = await db2.query(
      `SELECT id,equipment_id,issue_id,created_at FROM photos WHERE issue_id=ANY($1::uuid[]) ORDER BY created_at,id`,
      [items.map((item) => item.id)]
    );
    for (const item of items) item.photos = photos.rows.filter((photo) => photo.issue_id === item.id);
  }
  return { items, hasMore: rows.length > 25 };
}
async function createIssue(db2, user, input) {
  return db2.transaction(async (tx) => {
    await lockEquipment(tx, input.equipmentId);
    const existing = await tx.query(
      "SELECT * FROM issues WHERE reporter_id=$1 AND request_id=$2",
      [user.id, input.requestId]
    );
    if (existing.rows[0]) {
      const record = existing.rows[0];
      if (record.equipment_id !== input.equipmentId || record.booking_id !== (input.bookingId || null) || record.description !== input.description) {
        fail(409, "REQUEST_REUSED", "This request ID was used for a different condition report.");
      }
      return { id: record.id };
    }
    if (user.role !== "staff" || input.bookingId) {
      const { rows } = await tx.query("SELECT * FROM bookings WHERE id=$1", [input.bookingId || null]);
      const booking = rows[0];
      if (!booking || booking.equipment_id !== input.equipmentId || user.role !== "staff" && booking.user_id !== user.id) fail(404, "NOT_FOUND", "Loan was not found.");
      if (!["checked_out", "returned"].includes(booking.status)) fail(409, "NO_LOAN", "Report a condition issue for equipment you have collected.");
    }
    const id = randomUUID5();
    await tx.query(
      `INSERT INTO issues (id,equipment_id,booking_id,reporter_id,request_id,description)
      VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, input.equipmentId, input.bookingId || null, user.id, input.requestId, input.description]
    );
    await event(tx, user.id, input.equipmentId, "issue_reported", { issueId: id }, input.bookingId || null);
    return { id };
  });
}
async function resolveIssue(db2, user, id, input) {
  await db2.transaction(async (tx) => {
    const found = await assertIssueAccess(tx, user, id);
    await lockEquipment(tx, found.equipment_id);
    const issue = await assertIssueAccess(tx, user, id, true);
    assertVersion(input.expectedVersion, issue.version);
    await tx.query(
      `UPDATE issues SET status='resolved',resolution=$2,resolved_by=$3,resolved_at=now(),version=version+1 WHERE id=$1`,
      [id, input.resolution, user.id]
    );
    await event(
      tx,
      user.id,
      issue.equipment_id,
      "issue_resolved",
      { issueId: id, resolution: input.resolution },
      issue.booking_id
    );
  });
}

// server/services/photos.ts
import { randomUUID as randomUUID6, createHash } from "node:crypto";
import { mkdir, writeFile, unlink, readFile } from "node:fs/promises";
import path3 from "node:path";
import sharp from "sharp";
import { put, get, del } from "@vercel/blob";
function photoPath(dataDir, id) {
  return path3.join(dataDir, "uploads", `${id}.webp`);
}
var blobPath = (id) => `photos/${id}.webp`;
function useBlobPhotos() {
  return process.env.PHOTO_STORAGE === "blob" || process.env.VERCEL === "1";
}
function maxUploadBytes() {
  return process.env.VERCEL === "1" ? 4 * 1024 * 1024 : MAX_UPLOAD_BYTES;
}
async function savePhoto(dataDir, id, image) {
  if (useBlobPhotos()) {
    await put(blobPath(id), new Blob([new Uint8Array(image)], { type: "image/webp" }), {
      access: "private",
      contentType: "image/webp"
    });
    return;
  }
  await mkdir(path3.join(dataDir, "uploads"), { recursive: true });
  await writeFile(photoPath(dataDir, id), image, { flag: "wx" });
}
async function removeStoredPhoto(dataDir, id) {
  if (useBlobPhotos()) await del(blobPath(id));
  else await unlink(photoPath(dataDir, id));
}
async function authorizeUpload(tx, user, equipmentId, issueId) {
  if (issueId) {
    const issue = await assertIssueAccess(tx, user, issueId, true);
    if (issue.equipment_id !== equipmentId)
      fail(404, "NOT_FOUND", "Condition report was not found.");
  } else if (user.role !== "staff")
    fail(403, "STAFF_REQUIRED", "Only staff can add catalog photos.");
}
async function uploadPhoto(db2, dataDir, user, equipmentId, issueId, file, uploadId) {
  if (!file || file.size === 0) fail(422, "FILE_REQUIRED", "Choose a photo to upload.");
  if (file.size > maxUploadBytes())
    fail(413, "FILE_TOO_LARGE", `Photos must be no larger than ${maxUploadBytes() / (1024 * 1024)} MiB.`);
  await authorizeUpload(db2, user, equipmentId, issueId);
  let image;
  try {
    const metadata = await sharp(file.buffer, {
      limitInputPixels: 4e7,
      animated: false
    }).metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format || "") || (metadata.pages || 1) > 1) {
      fail(415, "IMAGE_FORMAT", "Use a still JPEG, PNG, or WebP photo.");
    }
    image = await sharp(file.buffer, { limitInputPixels: 4e7 }).rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    if (process.env.VERCEL === "1" && image.length > maxUploadBytes()) {
      image = await sharp(file.buffer, { limitInputPixels: 4e7 }).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 65 }).toBuffer();
      if (image.length > maxUploadBytes())
        fail(413, "FILE_TOO_LARGE", "This photo could not be compressed below the hosted photo limit.");
    }
  } catch (error) {
    if (error && typeof error === "object" && "status" in error) throw error;
    fail(415, "INVALID_IMAGE", "This file could not be read as a supported image.");
  }
  const sourceHash = createHash("sha256").update(file.buffer).digest("hex");
  const id = randomUUID6();
  let savedId = id;
  await savePhoto(dataDir, id, image);
  try {
    await db2.transaction(async (tx) => {
      await lockEquipment(tx, equipmentId);
      await authorizeUpload(tx, user, equipmentId, issueId);
      const previous = await tx.query(
        "SELECT * FROM photos WHERE uploaded_by=$1 AND upload_request_id=$2",
        [user.id, uploadId]
      );
      if (previous.rows[0]) {
        const photo = previous.rows[0];
        if (photo.equipment_id !== equipmentId || photo.issue_id !== (issueId || null) || photo.source_hash !== sourceHash) {
          fail(409, "REQUEST_REUSED", "This upload ID was used for another photo.");
        }
        savedId = photo.id;
        return;
      }
      const { rows } = await tx.query(
        `SELECT count(*)::int AS count FROM photos
        WHERE equipment_id=$1 AND issue_id IS NOT DISTINCT FROM $2::uuid`,
        [equipmentId, issueId || null]
      );
      if (rows[0].count >= MAX_PHOTOS)
        fail(
          409,
          "PHOTO_LIMIT",
          `Keep up to ${MAX_PHOTOS} photos for this item or condition report.`
        );
      await tx.query(
        "INSERT INTO photos (id,equipment_id,issue_id,uploaded_by,upload_request_id,source_hash) VALUES ($1,$2,$3,$4,$5,$6)",
        [id, equipmentId, issueId || null, user.id, uploadId, sourceHash]
      );
      await event(tx, user.id, equipmentId, "photo_added", {
        photoId: id,
        issueId: issueId || null
      });
    });
  } catch (error) {
    await removeStoredPhoto(dataDir, id).catch(() => {
    });
    throw error;
  }
  if (savedId !== id) await removeStoredPhoto(dataDir, id).catch(() => {
  });
  return { id: savedId };
}
async function authorizePhoto(db2, user, id) {
  const { rows } = await db2.query(
    "SELECT id,equipment_id,issue_id,created_at FROM photos WHERE id=$1",
    [id]
  );
  const photo = rows[0];
  if (!photo) fail(404, "NOT_FOUND", "Photo was not found.");
  if (photo.issue_id) await assertIssueAccess(db2, user, photo.issue_id);
  return photo;
}
async function removeCatalogPhoto(db2, dataDir, user, id) {
  await db2.transaction(async (tx) => {
    const found = await tx.query("SELECT * FROM photos WHERE id=$1", [id]);
    const photo = found.rows[0];
    if (!photo || photo.issue_id) fail(404, "NOT_FOUND", "Catalog photo was not found.");
    await lockEquipment(tx, photo.equipment_id);
    await tx.query("DELETE FROM photos WHERE id=$1", [id]);
    await event(tx, user.id, photo.equipment_id, "photo_removed", { photoId: id });
  });
  await removeStoredPhoto(dataDir, id).catch(() => {
  });
}
async function readPhoto(dataDir, id) {
  if (useBlobPhotos()) {
    const result = await get(blobPath(id), { access: "private" });
    if (!result?.stream) fail(404, "FILE_UNAVAILABLE", "This photo is unavailable. Contact staff.");
    return Buffer.from(await new Response(result.stream).arrayBuffer());
  }
  try {
    return await readFile(photoPath(dataDir, id));
  } catch {
    fail(404, "FILE_UNAVAILABLE", "This photo is unavailable. Contact staff.");
  }
}

// server/app.ts
var page = z2.coerce.number().int().min(1).max(1e4).default(1);
var bookingFilters = z2.object({
  page,
  date: date.optional(),
  status: z2.enum(["reserved", "checked_out", "returned", "cancelled", "no_show"]).optional(),
  overdue: z2.enum(["true", "false"]).optional()
}).strict();
function createApp(db2, config2, options = {}) {
  const app2 = express();
  const today = () => clubToday(config2.timeZone, options.now?.() || /* @__PURE__ */ new Date());
  app2.disable("x-powered-by");
  if (config2.trustProxyHops) app2.set("trust proxy", config2.trustProxyHops);
  app2.use(helmet({
    contentSecurityPolicy: config2.production ? {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "blob:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"]
      }
    } : false,
    strictTransportSecurity: config2.production ? void 0 : false
  }));
  app2.use(
    "/api",
    (_req, res, next) => {
      res.setHeader("Cache-Control", "private, no-store");
      res.locals.requestId = randomUUID7();
      res.setHeader("X-Request-Id", res.locals.requestId);
      next();
    }
  );
  app2.get(
    "/api/health",
    async (_req, res) => {
      await db2.query("SELECT 1");
      res.json({ status: "ok" });
    }
  );
  const limiter = (limit, windowMs) => rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => !!options.testing,
    handler: (_req, res) => res.status(429).json({ error: { code: "RATE_LIMIT", message: "Too many requests. Try again later." } })
  });
  app2.use("/api", limiter(600, 15 * 60 * 1e3));
  app2.use(express.json({ limit: "32kb" }));
  app2.use(session2({
    name: "equipment.sid",
    secret: config2.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    store: new SqlSessionStore(db2),
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: config2.production,
      maxAge: 12 * 60 * 60 * 1e3,
      path: "/"
    }
  }));
  app2.use(
    "/api",
    (req, _res, next) => {
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.get("Origin") && req.get("Origin") !== config2.origin) {
        fail(403, "ORIGIN_REJECTED", "This request did not come from the application.");
      }
      next();
    },
    csrfGuard,
    loadUser(db2)
  );
  const auth = authHandlers(db2, config2.allowSignup);
  app2.get(
    "/api/settings",
    (_req, res) => res.json({
      name: config2.clubName,
      timeZone: config2.timeZone,
      today: today(),
      demo: config2.demo,
      allowSignup: config2.allowSignup,
      maxUploadBytes: maxUploadBytes(),
      maxLoanDays: MAX_LOAN_DAYS,
      bookingHorizonDays: BOOKING_HORIZON_DAYS
    })
  );
  app2.get(
    "/api/auth/session",
    (req, res) => res.json({ user: req.user || null, csrfToken: csrfToken(req) })
  );
  app2.post("/api/auth/login", limiter(20, 15 * 60 * 1e3), auth.login);
  app2.post("/api/auth/register", limiter(10, 60 * 60 * 1e3), auth.register);
  app2.post("/api/auth/logout", auth.logout);
  app2.use("/api", requireUser);
  app2.get(
    "/api/equipment",
    async (req, res) => {
      const input = z2.object({
        q: z2.string().trim().max(100).optional(),
        category: z2.enum(CATEGORIES).optional(),
        start: date.optional(),
        end: date.optional(),
        retired: z2.enum(["true", "false"]).optional(),
        page
      }).strict().parse(req.query);
      if (Boolean(input.start) !== Boolean(input.end)) fail(422, "DATES_REQUIRED", "Choose both pickup and return dates.");
      if (input.start && input.end) validateDates(input.start, input.end, today());
      res.json(await listEquipment(
        db2,
        today(),
        { ...input, includeRetired: req.user.role === "staff" && input.retired === "true" }
      ));
    }
  );
  app2.get(
    "/api/equipment/:id",
    async (req, res) => res.json(await equipmentDetails(db2, uuid.parse(req.params.id), today(), req.user))
  );
  app2.post(
    "/api/equipment",
    requireStaff,
    async (req, res) => res.status(201).json(await createEquipment(db2, req.user, equipmentInput.parse(req.body)))
  );
  app2.patch(
    "/api/equipment/:id",
    requireStaff,
    async (req, res) => res.json(await updateEquipment(
      db2,
      req.user,
      uuid.parse(req.params.id),
      today(),
      equipmentUpdateInput.parse(req.body)
    ))
  );
  app2.get(
    "/api/bookings",
    async (req, res) => {
      const input = bookingFilters.parse(req.query);
      res.json(await listBookings(db2, req.user, today(), { ...input, overdue: input.overdue === "true" }));
    }
  );
  app2.get(
    "/api/staff/bookings",
    requireStaff,
    async (req, res) => {
      const input = bookingFilters.parse(req.query);
      res.json(await listBookings(db2, req.user, today(), { ...input, overdue: input.overdue === "true", staff: true }));
    }
  );
  app2.get(
    "/api/bookings/:id",
    async (req, res) => res.json(await bookingDetails(db2, req.user, today(), uuid.parse(req.params.id)))
  );
  app2.post(
    "/api/bookings",
    async (req, res) => {
      const result = await reserve(db2, req.user, today(), reservationInput.parse(req.body));
      res.status(result.repeated ? 200 : 201).json(result);
    }
  );
  app2.post(
    "/api/bookings/:id/:action",
    async (req, res) => {
      const action = z2.enum(["cancel", "checkout", "return", "no-show"]).parse(req.params.action);
      res.json(await changeBooking(
        db2,
        req.user,
        today(),
        uuid.parse(req.params.id),
        action,
        actionInput.parse(req.body)
      ));
    }
  );
  app2.get(
    "/api/issues",
    async (req, res) => {
      const input = z2.object({ page, status: z2.enum(["open", "resolved"]).optional(), equipmentId: uuid.optional() }).strict().parse(req.query);
      res.json(await listIssues(db2, req.user, input));
    }
  );
  app2.post(
    "/api/issues",
    async (req, res) => res.status(201).json(await createIssue(db2, req.user, issueInput.parse(req.body)))
  );
  app2.post(
    "/api/issues/:id/resolve",
    requireStaff,
    async (req, res) => {
      await resolveIssue(db2, req.user, uuid.parse(req.params.id), resolveInput.parse(req.body));
      res.status(204).end();
    }
  );
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes(), files: 1, fields: 2, parts: 3 }
  });
  app2.post(
    "/api/equipment/:id/photos",
    limiter(30, 10 * 60 * 1e3),
    upload.single("file"),
    async (req, res) => {
      const input = z2.object({ issueId: uuid.optional(), uploadId: uuid }).strict().parse(req.body);
      res.status(201).json(await uploadPhoto(
        db2,
        config2.dataDir,
        req.user,
        uuid.parse(req.params.id),
        input.issueId,
        req.file,
        input.uploadId
      ));
    }
  );
  app2.get(
    "/api/photos/:id",
    async (req, res) => {
      const id = uuid.parse(req.params.id);
      await authorizePhoto(db2, req.user, id);
      const image = await readPhoto(config2.dataDir, id);
      res.type("image/webp").set("Content-Disposition", "inline").send(image);
    }
  );
  app2.delete(
    "/api/photos/:id",
    requireStaff,
    async (req, res) => {
      await removeCatalogPhoto(db2, config2.dataDir, req.user, uuid.parse(req.params.id));
      res.status(204).end();
    }
  );
  app2.get(
    "/api/staff/summary",
    requireStaff,
    async (_req, res) => {
      const day = today();
      const { rows } = await db2.query(
        `SELECT
      (SELECT count(*)::int FROM bookings WHERE status='reserved' AND start_date=$1::date) AS pickups_today,
      (SELECT count(*)::int FROM bookings WHERE status='checked_out') AS checked_out,
      (SELECT count(*)::int FROM bookings WHERE status='checked_out' AND end_date < $1::date) AS overdue,
      (SELECT count(*)::int FROM bookings WHERE status='reserved' AND start_date < $1::date) AS missed_pickups,
      (SELECT count(*)::int FROM equipment WHERE condition='maintenance') AS maintenance,
      (SELECT count(*)::int FROM issues WHERE status='open') AS open_issues`,
        [day]
      );
      const usage = await db2.query(`SELECT e.id,e.name,e.asset_tag,count(b.id)::int AS loans
      FROM equipment e LEFT JOIN bookings b ON b.equipment_id=e.id AND b.checked_out_at IS NOT NULL
      GROUP BY e.id,e.name,e.asset_tag ORDER BY loans DESC,e.name LIMIT 6`);
      res.json({ ...rows[0], usage: usage.rows, today: day });
    }
  );
  app2.use("/api", (_req, _res) => fail(404, "NOT_FOUND", "API route was not found."));
  if (config2.production) {
    app2.use(express.static(path4.resolve("dist/web"), { index: false }));
    app2.get("/{*path}", (_req, res) => res.sendFile(path4.resolve("dist/web/index.html")));
  }
  const errors = (error, _req, res, _next) => {
    if (res.headersSent) {
      _next(error);
      return;
    }
    let status = 500;
    let code = "INTERNAL_ERROR";
    let message = "The request could not be completed. Try again.";
    let details;
    if (error instanceof ZodError) {
      status = 422;
      code = "INVALID_INPUT";
      message = error.issues[0]?.message || "Check your input.";
      details = error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }));
    } else if (error instanceof multer.MulterError) {
      status = error.code === "LIMIT_FILE_SIZE" ? 413 : 422;
      code = "UPLOAD_REJECTED";
      message = status === 413 ? "Photos must be no larger than 8 MiB." : "Upload one photo at a time.";
    } else if (error?.type === "entity.parse.failed") {
      status = 400;
      code = "INVALID_JSON";
      message = "The request body is not valid JSON.";
    } else if (error?.type === "entity.too.large") {
      status = 413;
      code = "BODY_TOO_LARGE";
      message = "The request is too large.";
    } else if (sqlState(error) === "23505") {
      status = 409;
      code = "CONFLICT";
      message = "This record or reservation already exists. Refresh and try again.";
    } else if (typeof error?.status === "number" && error.status >= 400 && error.status < 500) {
      status = error.status;
      code = error.code || "REQUEST_REJECTED";
      message = error.message;
    }
    if (status >= 500 && !options.testing) console.error("Request failed", res.locals.requestId, error?.name, sqlState(error));
    res.status(status).json({ error: { code, message, details, requestId: res.locals.requestId } });
  };
  app2.use(errors);
  return app2;
}

// server/vercel-route.ts
function restoreApiUrl(rawUrl) {
  const url = new URL(rawUrl, "https://internal.invalid");
  const route = url.searchParams.get("apiPath");
  if (route !== null) {
    url.searchParams.delete("apiPath");
    if (url.pathname === "/api/index") url.pathname = `/api/${route.replace(/^\/+/, "")}`;
    return `${url.pathname}${url.search}`;
  }
  return rawUrl;
}

// server/vercel-entry.ts
var config = loadConfig();
if (!config.production || !config.databaseUrl) {
  throw new Error("The Vercel API requires NODE_ENV=production and DATABASE_URL.");
}
var db = await openDatabase(config);
var migration = await db.query("SELECT version FROM schema_migrations WHERE version=1");
if (!migration.rows.length) throw new Error("Run database migrations before deploying the API.");
var app = createApp(db, config);
function handler(req, res) {
  req.url = restoreApiUrl(req.url || "/");
  app(req, res);
}
export {
  handler as default
};
