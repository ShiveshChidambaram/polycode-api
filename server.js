import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';

const app = express();
const PORT = process.env.PORT || 8787;
const ORIGIN = process.env.CORS_ORIGIN || '*'; // set to your domain in prod
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

if (!OPENAI_API_KEY) {
  console.warn('[WARN] OPENAI_API_KEY not set. API routes will return 500.');
}

app.set('trust proxy', 1);
app.use(helmet({contentSecurityPolicy: false}));
app.use(cors({ origin: ORIGIN, methods: ['POST', 'OPTIONS'] }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan('tiny'));

// Basic rate limiting per IP
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60, // 60 req/min per IP
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Schemas
const translateSchema = z.object({
  code: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1)
});

const generateSchema = z.object({
  concept: z.string().min(1),
  lang: z.string().min(1),
  description: z.string().default('')
});

// Health
app.get('/health', (_req, res) => {
  res.json({ ok: true, model: OPENAI_MODEL });
});

// Translate endpoint
app.post('/v1/translate', async (req, res) => {
  try {
    const { code, from, to } = translateSchema.parse(req.body);
    if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY missing');

    const system = `You are a strict code transpiler. Convert ${from} to ${to}.
- Keep logic identical.
- Prefer idiomatic ${to}.
- Do not explain. Output ONLY code.`;

    const user = `SOURCE (${from}):\n${code}\n\nTARGET (${to}):`;

    const r = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    });

    if (!r.ok) {
      const text = await r.text();
      return res.status(502).json({ error: 'upstream_error', detail: text.slice(0, 400) });
    }
    const data = await r.json();
    const out = data?.choices?.[0]?.message?.content?.trim() || '';
    res.json({ code: out });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: 'bad_request', detail: e?.message || String(e) });
  }
});

// Generate endpoint
app.post('/v1/generate', async (req, res) => {
  try {
    const { concept, lang, description } = generateSchema.parse(req.body);
    if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY missing');

    const system = `You generate minimal, runnable ${lang} code for beginners, based on a given concept.`;
    const user = `Concept: ${concept}\nLanguage: ${lang}\nDescription: ${description}\nConstraints:\n- Keep it short and correct.\n- Print something to show output.\n- No explanations, output ONLY code.`;

    const r = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.1,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    });

    if (!r.ok) {
      const text = await r.text();
      return res.status(502).json({ error: 'upstream_error', detail: text.slice(0, 400) });
    }
    const data = await r.json();
    const out = data?.choices?.[0]?.message?.content?.trim() || '';
    res.json({ code: out });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: 'bad_request', detail: e?.message || String(e) });
  }
});

app.listen(PORT, () => {
  console.log(`[POLYCODE API] listening on :${PORT}`);
  console.log(`CORS origin: ${ORIGIN}`);
});
