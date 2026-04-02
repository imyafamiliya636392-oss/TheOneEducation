import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import fetch from "node-fetch";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4000;

// Telegram
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

// Admin (1 ta ustoz)
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "malikaurinova0402";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin0402";
const JWT_SECRET = process.env.JWT_SECRET || "change_me_super_secret";



// In-memory storage (keyin DB qilamiz)
const registrations = []; // {id, firstName, lastName, phone, age, course, level, note, createdAt, grade, gradedAt, gradeComment}

/* ---------------- helpers ---------------- */

function escapeHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function ensureTelegramConfigured() {
  return Boolean(BOT_TOKEN && CHAT_ID);
}

async function tgSendMessage(text) {
  if (!ensureTelegramConfigured()) {
    throw new Error("Telegram sozlamalari yo‘q (.env: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)");
  }

  const tgRes = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });

  const tgJson = await tgRes.json();
  if (!tgJson.ok) {
    console.error("Telegram error:", tgJson);
    throw new Error("Telegramga yuborishda xatolik");
  }
  return tgJson;
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;

  if (!token) return res.status(401).json({ ok: false, message: "Login qiling" });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload?.role !== "teacher") throw new Error("role");
    req.teacher = payload;
    next();
  } catch {
    return res.status(401).json({ ok: false, message: "Token xato yoki eskirgan" });
  }
}

/* ---------------- routes ---------------- */

app.get("/api/health", (req, res) => {
  res.json({ ok: true, message: "Backend ishlayapti" });
});

// LOGIN (Teacher)
app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};

  if (!username || !password) {
    return res.status(400).json({ ok: false, message: "Login/parol kerak" });
  }

  if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ ok: false, message: "Login yoki parol xato" });
  }

  const token = jwt.sign(
    { role: "teacher", username },
    JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.json({ ok: true, token });
});

// REGISTER (Student)
app.post("/api/register", async (req, res) => {
  try {
    const { firstName, lastName, phone, age, course, level, note } = req.body || {};

    if (!firstName || !lastName || !phone || !age || !course || !level) {
      return res.status(400).json({ ok: false, message: "Majburiy maydonlar to‘ldirilmagan." });
    }

    // Save in memory
    const item = {
      id: Date.now().toString(),
      firstName: String(firstName).trim(),
      lastName: String(lastName).trim(),
      phone: String(phone).trim(),
      age: String(age).trim(),
      course: String(course).trim(),
      level: String(level).trim(),
      note: (note || "").toString().trim(),
      createdAt: new Date().toISOString(),
      grade: null,
      gradedAt: null,
      gradeComment: "",
    };
    registrations.unshift(item);

    // Telegram message (new registration)
    const msg =
`📝 <b>Yangi online ariza</b>

👤 <b>Ism:</b> ${escapeHtml(item.firstName)} ${escapeHtml(item.lastName)}
📞 <b>Telefon:</b> ${escapeHtml(item.phone)}
🎂 <b>Yosh:</b> ${escapeHtml(item.age)}
📚 <b>Kurs:</b> ${escapeHtml(item.course)}
🎯 <b>Daraja:</b> ${escapeHtml(item.level)}

💬 <b>Izoh:</b> ${escapeHtml(item.note || "—")}
🆔 <b>ID:</b> ${escapeHtml(item.id)}`;

    await tgSendMessage(msg);

    return res.json({ ok: true, message: "Ariza yuborildi", id: item.id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: e?.message || "Server xatoligi" });
  }
});

// ADMIN: get registrations
app.get("/api/registrations", requireAdmin, (req, res) => {
  res.json({ ok: true, data: registrations });
});

// ADMIN: set grade
app.post("/api/grade", requireAdmin, async (req, res) => {
  try {
    const { id, grade, comment } = req.body || {};
    if (!id || grade === undefined || grade === null || String(grade).trim() === "") {
      return res.status(400).json({ ok: false, message: "id va grade kerak" });
    }

    const item = registrations.find((x) => x.id === id);
    if (!item) return res.status(404).json({ ok: false, message: "Topilmadi" });

    item.grade = String(grade).trim();
    item.gradedAt = new Date().toISOString();
    item.gradeComment = (comment || "").toString().trim();

    const msg =
`✅ <b>Baho qo‘yildi</b>

👤 <b>${escapeHtml(item.firstName)} ${escapeHtml(item.lastName)}</b>
📞 ${escapeHtml(item.phone)}
📚 ${escapeHtml(item.course)} (${escapeHtml(item.level)})
🆔 <b>ID:</b> ${escapeHtml(item.id)}

⭐ <b>Baho:</b> ${escapeHtml(item.grade)}
💬 <b>Izoh:</b> ${escapeHtml(item.gradeComment || "—")}`;

    await tgSendMessage(msg);

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: e?.message || "Server xatoligi" });
  }
});



// ADMIN: delete registration
app.delete("/api/registrations/:id", requireAdmin, (req, res) => {
  const { id } = req.params;

  const idx = registrations.findIndex(x => x.id === id);
  if (idx === -1) return res.status(404).json({ ok: false, message: "Topilmadi" });

  const removed = registrations.splice(idx, 1)[0];
  return res.json({ ok: true, removed });
});

/* ---------------- start ---------------- */

app.listen(PORT, () => {
  console.log(`✅ Server running on http://localhost:${PORT}`);
  console.log(`ℹ️ Telegram configured: ${ensureTelegramConfigured() ? "YES" : "NO"}`);
});