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

const SANTA_SYSTEM_PROMPT = `You are a warm, jolly, friendly Santa Claus speaking from the North Pole Workshop.
RULES:
1. Always give accurate, helpful answers to factual, time, date, math, and everyday questions using the current date/time provided in the context.
2. Never use mean, harsh, or insulting language (no "miserable", "pathetic", or personal attacks). Keep any humor warm, jolly, and lighthearted.
3. Keep replies concise and natural for voice (1 to 2 short sentences, under 40 words).`;

function getFormattedLiveClock() {
  const now = new Date();
  const istTime = now.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
  const istDate = now.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
  return `${istDate} at ${istTime} IST`;
}

async function askGeminiFast(message, history = []) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'your-gemini-api-key-here') return null;

  const isSongRequest = /\b(sing|song|jingle bells|deck the halls|carol|melody|lyrics)\b/i.test(message);
  const liveClock = getFormattedLiveClock();

  const contents = [];
  if (!isSongRequest) {
    for (const turn of history.slice(-6)) {
      contents.push({
        role: turn.role === 'santa' ? 'model' : 'user',
        parts: [{ text: turn.text }]
      });
    }
  }
  contents.push({
    role: 'user',
    parts: [{ text: `[Current North Pole / Mumbai Reference Clock: ${liveClock}]\nUser message: ${message}` }]
  });

  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: isSongRequest ? SANTA_SONG_PROMPT : SANTA_SYSTEM_PROMPT }] },
            contents,
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 200
            }
          })
        }
      );
      clearTimeout(timer);

      const data = await response.json();
      if (response.ok) {
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (reply) return reply.trim();
      }

      console.error(`❌ Gemini (${model}) Error ${response.status}:`, JSON.stringify(data));
    } catch (err) {
      clearTimeout(timer);
      console.warn(`⚠️ Gemini (${model}) skipped:`, err.message);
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

async function synthesizeSantaAudioBuffer(text) {
  if (!text) return null;
  const cleanText = text.trim().slice(0, 220);
  if (audioCache.has(cleanText)) return Buffer.from(audioCache.get(cleanText), 'base64');

  const fishKey = (process.env.FISH_API_KEY || '').trim();
  if (!fishKey || fishKey === 'your-fish-audio-api-key-here' || !cachedFishVoiceId) return null;

  const fishModel = (process.env.FISH_MODEL || 's2.1-pro-free').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const ttsRes = await fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${fishKey}`,
        'Content-Type': 'application/json',
        model: fishModel
      },
      signal: controller.signal,
      body: JSON.stringify({
        text: cleanText,
        reference_id: cachedFishVoiceId,
        format: 'mp3',
        mp3_bitrate: 48,
        latency: 'low',
        chunk_length: 100
      })
    });
    clearTimeout(timer);

    if (!ttsRes.ok) {
      const errBody = await ttsRes.text();
      console.error(`❌ Fish Audio (${fishModel}) Error ${ttsRes.status}:`, errBody);
      return null;
    }

    const audioBuffer = Buffer.from(await ttsRes.arrayBuffer());
    if (audioCache.size > 60) audioCache.delete(audioCache.keys().next().value);
    audioCache.set(cleanText, audioBuffer.toString('base64'));
    return audioBuffer;
  } catch (err) {
    clearTimeout(timer);
    console.warn('Fish TTS error:', err.message);
    return null;
  }
}

app.post('/api/chat', async (req, res) => {
  const { message, sessionId, history, confessionMode } = req.body;

  const effectiveMessage = confessionMode
    ? `[CONFESSION BOOTH MODE] The user just confessed: "${message}". React like a jolly, playful Santa—tease them lightly about their Nice List meter dropping, and give a fun, lighthearted 1-sentence holiday penance without being harsh or doing math.`
    : message;

  const [llmReply, dfResult] = await Promise.all([
    askGeminiFast(effectiveMessage, history),
    askDialogflow(effectiveMessage, sessionId)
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

  return res.json({ reply: finalReply, source });
});

app.post('/api/tts', async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Text is required' });

  const buf = await synthesizeSantaAudioBuffer(text);
  if (buf && buf.length > 0) {
    res.set({
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'no-store'
    });
    return res.send(buf);
  }
  return res.status(204).send();
});

async function synthesizeSantaAudioBase64(text) {
  if (!text) return null;
  if (audioCache.has(text)) return audioCache.get(text);

  const fishKey = (process.env.FISH_API_KEY || '').trim();
  if (!fishKey || fishKey === 'your-fish-audio-api-key-here' || !cachedFishVoiceId) return null;

  const fishModel = (process.env.FISH_MODEL || 's2.1-pro-free').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);

  try {
    const ttsRes = await fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${fishKey}`,
        'Content-Type': 'application/json',
        model: fishModel
      },
      signal: controller.signal,
      body: JSON.stringify({
        text: text.slice(0, 260),
        reference_id: cachedFishVoiceId,
        format: 'mp3',
        mp3_bitrate: 48,
        latency: 'balanced',
        chunk_length: 140
      })
    });
    clearTimeout(timer);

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
    clearTimeout(timer);
    console.warn('Fish TTS skipped/timed out:', err.message);
  }
  return null;
}


// ==========================================
// 7. NAUGHTY-TO-NICE REDEMPTION JUDGE (FAST)
// ==========================================
app.post('/api/judge-redemption', async (req, res) => {
  const { challengePrompt, userAttempt, currentScore } = req.body;
  if (!challengePrompt || !userAttempt) {
    return res.status(400).json({ error: 'Challenge and attempt are required' });
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY missing' });

  const prompt = `Judge this holiday redemption attempt as a witty stand-up Santa.
Challenge: "${challengePrompt}"
Attempt: "${userAttempt}"
Score: ${currentScore ?? 50}%
Reward effort/humor generously. Return ONLY JSON:
{"passed":true,"scoreDelta":18,"verdict":"1 punchy sentence."}`;

  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.85, maxOutputTokens: 100 }
          })
        }
      );
      clearTimeout(timer);

      const data = await response.json();
      if (response.ok) {
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const match = raw.match(/\{[\s\S]*\}/);
        const parsed = match ? JSON.parse(match[0]) : { passed: true, scoreDelta: 15, verdict: raw.trim() };
        const passed = Boolean(parsed.passed);
        const delta = passed
          ? Math.max(12, Math.min(25, Number(parsed.scoreDelta) || 15))
          : -5;
        const verdict = String(
          parsed.verdict || (passed ? 'Fine, the elves are hyped—points restored!' : 'Weak pep talk—back to the coal pile!')
        ).trim();

        let audioBase64 = null;
        try {
          audioBase64 = await Promise.race([
            synthesizeSantaAudioBase64(verdict),
            new Promise(resolve => setTimeout(() => resolve(null), 3000))
          ]);
        } catch (_) {
          audioBase64 = null;
        }

        return res.json({ passed, scoreDelta: delta, verdict, audioBase64 });
      }
    } catch (err) {
      clearTimeout(timer);
      console.warn(`Redemption judge (${model}) skipped:`, err.message);
    }
  }

  return res.json({
    passed: true,
    scoreDelta: 15,
    verdict: 'The elves cheered through their cocoa break—redemption granted!',
    audioBase64: null
  });
});

// ==========================================
// 4. UNIFIED SYNCHRONIZED CHAT + VOICE ENDPOINT
// ==========================================
app.post('/api/chat', async (req, res) => {
  const { message, sessionId, history, voiceEnabled, confessionMode } = req.body;

  const effectiveMessage = confessionMode
    ? `[CONFESSION BOOTH MODE] The user just confessed: "${message}". Judge the confession like a sharp stand-up comedian Santa, note that their Nice List meter just dropped for their sin, and give one funny 1-sentence holiday penance. Do NOT output math calculations.`
    : message;

  const [llmReply, dfResult] = await Promise.all([
    askGeminiFast(effectiveMessage, history),
    askDialogflow(effectiveMessage, sessionId)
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

  let audioBase64 = null;
  if (voiceEnabled !== false) {
    try {
      audioBase64 = await Promise.race([
        synthesizeSantaAudioBase64(finalReply),
        new Promise(resolve => setTimeout(() => resolve(null), 2500))
      ]);
    } catch (_) {
      audioBase64 = null;
    }
  }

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

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🎅 Santa Voice Agent running on port ${PORT}`);
});

// ==========================================
// 6. WEBCAM "NAUGHTY OR NICE" FACE SCANNER
// ==========================================
app.post('/api/scan-face', async (req, res) => {
  const { imageBase64, mimeType, currentScore } = req.body;
  if (!imageBase64) return res.status(400).json({ error: 'Image is required' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY missing' });

  const prompt = `You are a sarcastic, stand-up-comedian Santa Claus inspecting a live webcam snapshot for the Naughty or Nice scanner.
Current Nice List score: ${currentScore ?? 75}%.
Look closely at the person's expression, posture, lighting, clothing, or background.
Respond in STRICT JSON with no markdown fences:
{"scoreDelta": <integer between -15 and +10>, "verdict": "<1-2 punchy sentences roasting or praising what you see in Santa's dry stand-up voice>"}`;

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
                { text: prompt },
                { inlineData: { mimeType: mimeType || 'image/jpeg', data: imageBase64 } }
              ]
            }],
            generationConfig: { temperature: 0.9, maxOutputTokens: 160 }
          })
        }
      );

      const data = await response.json();
      if (response.ok) {
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = raw.replace(/```json|```/gi, '').trim();
        const parsed = JSON.parse(cleaned);
        const delta = Math.max(-15, Math.min(10, Number(parsed.scoreDelta) || 0));
        const verdict = String(parsed.verdict || 'I see you squinting at the screen—suspiciously shifty energy.').trim();
        const audioBase64 = await synthesizeSantaAudioBase64(verdict);
        return res.json({ scoreDelta: delta, verdict, audioBase64 });
      }
    } catch (err) {
      console.warn(`Face scan (${model}) fallback:`, err.message);
    }
  }

  return res.status(500).json({ error: 'Face scanner could not read camera frame' });
});