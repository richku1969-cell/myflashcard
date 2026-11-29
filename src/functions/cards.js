// 2회차 암기장 · AI 카드 생성 API
// 학생 앱 → (수업 코드 확인 · 길이/개수 제한 · 요청 횟수 제한) → Azure OpenAI(gpt-6-luna) → 카드 JSON
// 키를 쓰지 않습니다: Function App의 관리 ID에 'Cognitive Services OpenAI User' 역할을 주면 됩니다.
const { app } = require("@azure/functions");

const MAX_TEXT = 3000;       // 붙여 넣는 교과서 문단 최대 글자 수
const MAX_CARDS = 15;        // 한 번에 만들 수 있는 카드 수
const PER_MIN = 6;           // 같은 접속(IP)에서 1분에 보낼 수 있는 요청 수
const PER_CLASS_HOUR = 600;  // 수업 코드 하나가 1시간에 보낼 수 있는 요청 수

let client = null;
function getClient() {
  if (client) return client;
  const { OpenAI } = require("openai");
  const { DefaultAzureCredential, getBearerTokenProvider } = require("@azure/identity");
  const endpoint = (process.env.AZURE_OPENAI_ENDPOINT || "").replace(/\/+$/, "");
  const scope = process.env.AZURE_TOKEN_SCOPE || "https://cognitiveservices.azure.com/.default";
  client = new OpenAI({ baseURL: endpoint + "/openai/v1/", apiKey: getBearerTokenProvider(new DefaultAzureCredential(), scope) });
  return client;
}
function setClient(c) { client = c; } // 로컬 테스트용

// ---------- CORS: 학생 GitHub Pages 주소(*.github.io)와 로컬 테스트만 허용 ----------
function originAllowed(origin) {
  if (!origin) return false;
  const pats = (process.env.ALLOWED_ORIGINS || "https://*.github.io").split(",").map((s) => s.trim()).filter(Boolean);
  return pats.some((p) => new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*") + "$").test(origin));
}
function cors(origin) {
  return originAllowed(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600", Vary: "Origin" }
    : { Vary: "Origin" };
}

// ---------- 간단한 요청 횟수 제한 (인스턴스 메모리 기준) ----------
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(), arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return true; }
  arr.push(now); hits.set(key, arr); return false;
}

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["cards"],
  properties: { cards: { type: "array", items: { type: "object", additionalProperties: false, required: ["front", "back"],
    properties: { front: { type: "string" }, back: { type: "string" } } } } },
};
const SYSTEM = [
  "너는 고등학생의 암기 카드를 만드는 도우미야.",
  "규칙:",
  "- 학생이 준 글에 있는 내용만 사용해. 글에 없는 사실은 절대 지어내지 마.",
  "- 카드 1장에는 사실 1개만. 앞면은 질문, 뒷면은 짧은 답(한 문장 이내).",
  "- 앞면만 보고 답이 하나로 정해지게 써. '다음 중'이나 '위 글에서' 같은 표현은 쓰지 마.",
  "- 한국어로 써. 글이 영어 단어 목록이면 앞면은 영어 단어, 뒷면은 뜻.",
  "- 요청한 개수보다 적게 만들어도 돼. 글이 학습 내용이 아니면 빈 목록을 돌려줘.",
].join("\n");

async function generate(text, count, subject) {
  const res = await getClient().responses.create({
    model: process.env.AZURE_OPENAI_DEPLOYMENT || "gpt-6-luna",
    instructions: SYSTEM,
    input: `과목: ${subject || "미정"}\n만들 카드 수: 최대 ${count}장\n\n[학습 글]\n${text}`,
    text: { format: { type: "json_schema", name: "flashcards", strict: true, schema: SCHEMA } },
    max_output_tokens: 4000,
  });
  const data = JSON.parse(res.output_text || "{}");
  return (data.cards || [])
    .map((c) => ({ front: String(c.front || "").trim().slice(0, 300), back: String(c.back || "").trim().slice(0, 300) }))
    .filter((c) => c.front && c.back).slice(0, count);
}

async function handler(request, context) {
  const origin = request.headers.get("origin") || "";
  const h = cors(origin);
  const reply = (status, body) => ({ status, headers: { ...h, "Content-Type": "application/json; charset=utf-8" }, jsonBody: body });
  if (request.method === "OPTIONS") return { status: originAllowed(origin) ? 204 : 403, headers: h };
  if (!originAllowed(origin)) return reply(403, { error: "origin", message: "허용되지 않은 주소에서 보낸 요청이에요." });

  let body; try { body = await request.json(); } catch (e) { return reply(400, { error: "json", message: "요청 형식이 잘못됐어요." }); }
  const code = String(body.classCode || "").trim().toUpperCase();
  const codes = (process.env.CLASS_CODES || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (!codes.includes(code)) return reply(401, { error: "class_code", message: "수업 코드가 맞지 않아요. 강사에게 확인하세요." });

  const text = String(body.text || "").trim();
  if (text.length < 20) return reply(400, { error: "too_short", message: "학습 내용을 20자 이상 붙여 넣어 주세요." });
  if (text.length > MAX_TEXT) return reply(400, { error: "too_long", message: `한 번에 ${MAX_TEXT}자까지 보낼 수 있어요. 나눠서 보내 주세요.` });
  const count = Math.max(1, Math.min(MAX_CARDS, parseInt(body.count, 10) || 8));

  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if (limited("ip:" + ip, PER_MIN, 60_000)) return reply(429, { error: "rate", message: "요청이 너무 잦아요. 1분 뒤에 다시 눌러 주세요." });
  if (limited("class:" + code, PER_CLASS_HOUR, 3_600_000)) return reply(429, { error: "class_rate", message: "수업 전체 요청이 많아요. 잠시 뒤 다시 시도해 주세요." });

  try {
    const cards = await generate(text, count, String(body.subject || "").slice(0, 20));
    context.log(`cards ok code=${code} n=${cards.length} len=${text.length}`);
    return reply(200, { cards, model: process.env.AZURE_OPENAI_DEPLOYMENT || "gpt-6-luna" });
  } catch (err) {
    const status = err && err.status;
    context.error("generate failed", status, err && err.message);
    if (status === 429) return reply(429, { error: "upstream_rate", message: "AI 사용량이 잠시 많아요. 30초 뒤 다시 시도해 주세요." });
    if (status === 400 && /content|filter|policy/i.test(String(err.message))) return reply(400, { error: "filtered", message: "이 글로는 카드를 만들 수 없어요. 학습 내용만 붙여 넣어 주세요." });
    return reply(502, { error: "upstream", message: "AI 카드 생성에 실패했어요. 잠시 뒤 다시 시도해 주세요." });
  }
}

app.http("cards", { methods: ["POST", "OPTIONS"], authLevel: "anonymous", route: "cards", handler });
module.exports = { handler, setClient, originAllowed };
