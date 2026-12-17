// Website Content Generator: needs Node.js 18+, no packages to install.
const http = require("http");
const fs = require("fs");
const path = require("path");

// Load settings from the .env file next to this script. Values already set on the host win.
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split("\n")) {
    const m = line.trim().match(/^([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

// Loaded after .env, so the key is available.
const generate = require("./api/generate.js");
const KEY = process.env.GEMINI_API_KEY;
const PORT = process.env.PORT || 3000;

if (!KEY || KEY === "paste-your-key-here") {
  console.error("Put your key in the .env file (GEMINI_API_KEY=...) first. See README.md.");
  process.exit(1);
}

http.createServer((req, res) => {
  if (req.url === "/api/generate") {
    return generate(req, res).catch(() => res.destroy());
  }
  if (req.method === "GET" && (req.url === "/" || req.url.startsWith("/?"))) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return fs.createReadStream(path.join(__dirname, "public", "index.html")).pipe(res);
  }
  res.writeHead(404);
  res.end("Not found");
}).listen(PORT, () => console.log(`Open http://localhost:${PORT}`));
