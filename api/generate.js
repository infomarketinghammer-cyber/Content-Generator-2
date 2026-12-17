// Vercel runs this file at /api/generate. server.js uses it too when you run locally.
const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.MODEL || "gemini-3.8-flash";
const WAIT = Number(process.env.WAIT_MS) || 8000;
// "low" thinking makes each page much faster. Set THINKING=off to send no thinking setting.
const THINKING = process.env.THINKING || "low";
const API_URL = process.env.API_URL || `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const LANGS = ["English", "Hindi", "Hinglish"];

// Simple limit per visitor address, to protect your API bill.
const hits = new Map();
setInterval(() => hits.clear(), 10 * 60 * 1000).unref();

const send = (res, status, data) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
};
const clean = (v, max) => String(v || "").trim().slice(0, max);
const pick = (v, list) => (list.includes(v) ? v : list[0]);

async function generate(req, res) {
  // On Vercel the visitor address arrives in this header.
  const ip = (process.env.VERCEL && req.headers["x-forwarded-for"]) || req.socket.remoteAddress;
  hits.set(ip, (hits.get(ip) || 0) + 1);
  if (hits.get(ip) > 60) return send(res, 429, { error: "Too many requests. Please try again later." });

  if (!KEY) return send(res, 500, { error: "GEMINI_API_KEY is not set on the server." });

  let input;
  try {
    // Vercel reads the body for you (req.body); plain Node does not.
    input = req.body;
    if (input === undefined) {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 60000) return send(res, 413, { error: "Input is too long." });
      }
      input = JSON.parse(body);
    }
    input = input || {};
  } catch { return send(res, 400, { error: "Invalid request." }); }

  const name = clean(input.name, 100);
  const about = clean(input.about, 1000);
  const page = clean(input.page, 200);
  if (!name || !about || !page) return send(res, 400, { error: "Website name, services and a page are required." });
  const pages = (Array.isArray(input.pages) ? input.pages : []).slice(0, 20).map((v) => clean(v, 200));

  const prompt = `Write the website copy for ONE page only: ${page}.
The whole website has these pages: ${pages.join(", ")}.
Website name: ${name}
Category: ${clean(input.category, 60) || "Other"}
Services offered: ${about}
Owner's facts: ${clean(input.facts, 4000) || "none given"}
Email: ${clean(input.email, 200) || "not given"}
Phone number: ${clean(input.phone, 30) || "not given"}
Address: ${clean(input.address, 300) || "not given"}
Language: ${pick(input.lang, LANGS)}
Use a friendly tone. Use the contact details and owner's facts above exactly as given, wherever they fit, and never turn a given detail into a placeholder.
Write original content for an international audience in clear language. Build it around the owner's facts, avoid stock marketing phrases, and do not repeat sentences or ideas that belong on the other pages. Write in detail: 500 to 700 words, with a headline, an introduction, at least 5 sections with subheadings (2 or 3 full paragraphs or a clear list in each) and a call to action. For a FAQ page write at least 10 questions with full answers. For Terms and conditions or Privacy policy write a thorough draft with numbered sections suited to the category, without a sales call to action. Start with the page name in capitals between ===== marks. Plain text only, no markdown symbols. Do not invent facts such as prices, years, awards, policies or customer reviews. Only where such a detail is really needed and not given above, put a short placeholder in square brackets, such as [Year established] or [Cancellation period]; use at most 4 placeholders on this page, and prefer writing around a missing detail. Use exactly the same placeholder wording wherever the same detail repeats, and use square brackets for nothing else.`;

  try {
    let r, data, thinking = THINKING !== "off";
    // Free keys have a per-minute limit, so wait and try again when busy.
    for (let attempt = 0; attempt < 4; attempt++) {
      const generationConfig = { maxOutputTokens: 8000 };
      if (thinking) generationConfig.thinkingConfig = { thinkingLevel: THINKING };
      r = await fetch(API_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
      });
      data = await r.json().catch(() => ({}));
      // Older models do not know the thinking setting: try once more without it.
      if (r.status === 400 && thinking && /think/i.test(data.error?.message || "")) { thinking = false; continue; }
      if (![429, 500, 503].includes(r.status) || attempt === 3) break;
      // Wait as long as Google asks (retryDelay), else a short default.
      const hint = (data.error?.details || []).find((d) => d.retryDelay)?.retryDelay;
      const wait = Math.min(hint ? parseFloat(hint) * 1000 + 500 : WAIT * (attempt + 1), 40000);
      await new Promise((done) => setTimeout(done, wait));
    }
    if (!r.ok) throw new Error(data.error?.message || `API status ${r.status}`);
    const answer = data.candidates?.[0];
    const text = (answer?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
    if (!text) throw new Error("Empty answer, reason: " + (answer?.finishReason || data.promptFeedback?.blockReason));
    send(res, 200, { text, truncated: answer.finishReason === "MAX_TOKENS" });
  } catch (err) {
    console.error(err.message);
    send(res, 502, { error: "AI service error: " + err.message });
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  return generate(req, res);
};
