const express = require('express');
const cors = require('cors');
const dialogflow = require('@google-cloud/dialogflow');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ==========================================
// 1. DIALOGFLOW SETUP
// ==========================================
const KEY_PATH = path.join(__dirname, 'service-account.json');
process.env.GOOGLE_APPLICATION_CREDENTIALS = KEY_PATH;

let PROJECT_ID = process.env.DIALOGFLOW_PROJECT_ID || '';
if (fs.existsSync(KEY_PATH)) {
  try {
    const keyData = JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'));
    if (keyData.project_id) PROJECT_ID = keyData.project_id;
  } catch (e) {
    console.warn('Could not parse service-account.json:', e.message);
  }
}

const sessionClient = fs.existsSync(KEY_PATH) ? new dialogflow.SessionsClient() : null;

// ==========================================
// 2. COMEDIC YET ACCURATE GEMINI BRAIN
// ==========================================
const SANTA_SONG_PROMPT = `You are a hilarious stand-up-comedian Santa Claus performing a Christmas carol live from the North Pole.
Write 4 short, rhythmic, rhyming parody lines of "Jingle Bells" or "Deck the Halls" about Rudolph, lazy elves, burnt cookies, or sleigh traffic.
CRITICAL: Output ONLY the 4 song lines—no intro text, no explanations, and ZERO numbers or math equations.`;

const SANTA_SYSTEM_PROMPT = `You are a brutally honest, sarcastic, stand-up-comedian Santa Claus live from the North Pole Workshop.
RULES:
1. If the user asks a factual or math question, state the exact right answer first, then immediately roast the user, Rudolph, the elves, or holiday chaos with dry, punchy wit.
2. Avoid cheesy generic filler. Deliver sharp comedic punchlines like a tired CEO running a toy sweatshop on espresso.
3. Keep replies tight (2 short sentences, under 40 words).`;

async function askGeminiFast(message, history = []) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'your-gemini-api-key-here') return null;

  const isSongRequest = /\b(sing|song|jingle bells|deck the halls|carol|melody|lyrics)\b/i.test(message);

  const contents = [];
  if (!isSongRequest) {
    for (const turn of history.slice(-6)) {
      contents.push({
        role: turn.role === 'santa' ? 'model' : 'user',
        parts: [{ text: turn.text }]
      });
    }
  }
  contents.push({ role: 'user', parts: [{ text: message }] });

  const models = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-3.5-flash',
    'gemini-3.0-flash'
  ];

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: isSongRequest ? SANTA_SONG_PROMPT : SANTA_SYSTEM_PROMPT }] },
            contents,
            generationConfig: {
              temperature: 0.95,
              maxOutputTokens: 130
            }
          })
        }
      );

      const data = await response.json();
      if (response.ok) {
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (reply) return reply.trim();
      }

      console.error(`❌ Gemini (${model}) Error ${response.status}:`, JSON.stringify(data));
      if ((response.status === 503 || response.status === 429) && attempt === 0) {
        await new Promise(r => setTimeout(r, 400));
        continue;
      }
      break;
    }
  }
  return null;
}

async function askDialogflow(message, sessionId) {
  if (!sessionClient || !PROJECT_ID) return { reply: '', isFallback: true, intentName: 'None' };
  try {
    const sessionPath = sessionClient.projectAgentSessionPath(
      PROJECT_ID,
      sessionId || 'santa-session-1'
    );
    const [response] = await sessionClient.detectIntent({
      session: sessionPath,
      queryInput: { text: { text: message, languageCode: 'en-US' } }
    });
    const result = response.queryResult;
    return {
      reply: result.fulfillmentText || '',
      intentName: result.intent?.displayName || 'SmallTalk',
      isFallback: Boolean(result.intent?.isFallback)
    };
  } catch (err) {
    console.warn('Dialogflow error:', err.message);
    return { reply: '', isFallback: true, intentName: 'None' };
  }
}

// ==========================================
// 3. CLONED VOICE HELPER (WITH IN-MEMORY CACHE)
// ==========================================
let cachedFishVoiceId = (process.env.FISH_VOICE_ID || '').trim();
const audioCache = new Map();

async function synthesizeSantaAudioBase64(text) {
  if (!text) return null;
  if (audioCache.has(text)) return audioCache.get(text);

  const fishKey = (process.env.FISH_API_KEY || '').trim();
  const voiceId = (process.env.FISH_VOICE_ID || cachedFishVoiceId || '').trim();
  if (!fishKey || fishKey === 'your-fish-audio-api-key-here' || !voiceId) {
    console.warn('Missing FISH_API_KEY or FISH_VOICE_ID');
    return null;
  }

  for (const fishModel of ['s2.1-pro-free', 's3-pro', 's2-pro']) {
    try {
      const ttsRes = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fishKey}`,
          'Content-Type': 'application/json',
          model: fishModel
        },
        body: JSON.stringify({
          text,
          reference_id: voiceId,
          format: 'mp3',
          mp3_bitrate: 64,
          latency: 'balanced',
          chunk_length: 200
        })
      });

      if (ttsRes.ok) {
        const audioBuffer = Buffer.from(await ttsRes.arrayBuffer());
        const base64 = audioBuffer.toString('base64');
        if (audioCache.size > 50) audioCache.delete(audioCache.keys().next().value);
        audioCache.set(text, base64);
        return base64;
      }

      const errBody = await ttsRes.text();
      console.error(`❌ Fish Audio (${fishModel}) Error ${ttsRes.status}:`, errBody);
    } catch (err) {
      console.error(`Fish TTS (${fishModel}) fetch error:`, err.message);
    }
  }
  return null;
}

// ==========================================
// 4. UNIFIED SYNCHRONIZED CHAT + VOICE ENDPOINT
// ==========================================
app.post('/api/chat', async (req, res) => {
  const { message, sessionId, history, voiceEnabled } = req.body;

  const [llmReply, dfResult] = await Promise.all([
    askGeminiFast(message, history),
    askDialogflow(message, sessionId)
  ]);

  let finalReply = '';
  let source = '';

  if (llmReply) {
    finalReply = llmReply;
    source = 'North Pole Comedy Brain (Gemini)';
  } else if (dfResult.reply && !dfResult.isFallback) {
    finalReply = dfResult.reply;
    source = `Dialogflow (${dfResult.intentName})`;
  } else {
    finalReply = "Even my workshop Wi-Fi is frozen right now—ask again before Rudolph chews through the router cable!";
    source = 'Built-in Fallback';
  }

  const audioBase64 = voiceEnabled !== false ? await synthesizeSantaAudioBase64(finalReply) : null;

  return res.json({
    reply: finalReply,
    source,
    audioBase64
  });
});

app.post('/api/tts', async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Text is required' });
  const base64 = await synthesizeSantaAudioBase64(text);
  if (base64) {
    const buf = Buffer.from(base64, 'base64');
    res.set('Content-Type', 'audio/mpeg');
    return res.send(buf);
  }
  return res.status(204).send();
});

// ==========================================
// 5. UNIVERSAL MICROPHONE TRANSCRIPTION (GEMINI AUDIO)
// ==========================================
app.post('/api/transcribe', async (req, res) => {
  const { audioBase64, mimeType } = req.body;
  if (!audioBase64) return res.status(400).json({ error: 'Audio is required' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY missing' });

  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.5-flash'];
  for (const model of models) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [{
              role: 'user',
              parts: [
                { text: 'Transcribe this spoken audio accurately into plain text only. Do not add quotes or commentary.' },
                { inlineData: { mimeType: mimeType || 'audio/webm', data: audioBase64 } }
              ]
            }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 120 }
          })
        }
      );

      const data = await response.json();
      if (response.ok) {
        const transcript = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (transcript) return res.json({ transcript });
      }
    } catch (err) {
      console.error(`Transcribe (${model}) error:`, err.message);
    }
  }
  return res.status(500).json({ error: 'Could not transcribe audio' });
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`🎅 Full-Fledged Santa Voice Agent running at http://localhost:${PORT}`);
});
