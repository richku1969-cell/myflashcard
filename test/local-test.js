// 실제 Azure 없이 처리 흐름만 검사 (가짜 모델 사용)
process.env.CLASS_CODES = "VIBE1212";
process.env.ALLOWED_ORIGINS = "https://*.github.io,http://localhost:*";
const { handler, setClient, originAllowed } = require("../src/functions/cards.js");
let lastReq = null;
setClient({ responses: { create: async (req) => { lastReq = req; if (req.input.includes("FAIL429")) { const e = new Error("rate"); e.status = 429; throw e; }
  return { output_text: JSON.stringify({ cards: [{ front: "광합성이 일어나는 세포 소기관은?", back: "엽록체" }, { front: "광합성의 산물 두 가지는?", back: "포도당과 산소" }, { front: " ", back: "x" }] }) }; } } });
const ctx = { log() {}, error() {} };
const req = (origin, body, method = "POST", ip = "1.1.1.1") => ({ method, headers: new Map([["origin", origin], ["x-forwarded-for", ip]]), json: async () => body });
const T = "식물은 엽록체에서 빛에너지를 이용해 이산화탄소와 물로 포도당을 만들고 산소를 내보낸다. 이를 광합성이라 한다.";
(async () => {
  const out = [];
  const r = async (name, x) => { const res = await handler(x, ctx); out.push([name, res.status, res.jsonBody ? (res.jsonBody.error || res.jsonBody.cards.length + " cards") : "-", res.headers["Access-Control-Allow-Origin"] || ""]); return res; };
  await r("preflight ok", req("https://sm2601-cards.github.io", null, "OPTIONS"));
  await r("preflight bad origin", req("https://evil.example.com", null, "OPTIONS"));
  await r("bad origin", req("https://evil.example.com", { classCode: "VIBE1212", text: T }));
  await r("wrong code", req("https://a.github.io", { classCode: "nope", text: T }));
  await r("too short", req("https://a.github.io", { classCode: "vibe1212", text: "짧음" }));
  await r("too long", req("https://a.github.io", { classCode: "VIBE1212", text: "가".repeat(3001) }));
  const ok = await r("ok", req("https://a.github.io", { classCode: "VIBE1212", text: T, count: 5, subject: "과학" }));
  await r("upstream 429", req("https://a.github.io", { classCode: "VIBE1212", text: T + " FAIL429" }, "POST", "2.2.2.2"));
  for (let i = 0; i < 6; i++) await handler(req("http://localhost:8765", { classCode: "VIBE1212", text: T }, "POST", "3.3.3.3"), ctx);
  await r("ip rate limit", req("http://localhost:8765", { classCode: "VIBE1212", text: T }, "POST", "3.3.3.3"));
  console.table(out);
  console.log("cards:", ok.jsonBody.cards, "| model req:", lastReq.model, lastReq.text.format.type, "| max:", lastReq.input.split("\n")[1]);
  console.log("origin checks:", originAllowed("https://x.github.io"), originAllowed("https://x.github.io.evil.com"), originAllowed("https://github.io"));
})();
