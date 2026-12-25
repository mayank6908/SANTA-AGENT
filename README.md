# Full-Fledged Santa Claus Voice Agent

## ✨ Features
1. **Dialogflow Small Talk:** Handles greetings, banter, and any custom intents you trained.
2. **Full Q&A Brain (Gemini):** Whenever a user asks an open-ended question outside Small Talk (e.g. "Why is the sky blue?", "Tell me a story", "Help me with coding"), Dialogflow triggers its Default Fallback Intent and `server.js` seamlessly routes the question to Gemini in Santa's persona.
3. **Cloned Santa Voice (`/api/tts`):** Speaks every reply in the exact voice of your uploaded Santa sample (`santa-sample.wav` or `santa-sample.mp3`).


## 🌐 Live Demo

Web Link - [Visit Santa's Catalogue](https://ai-santa-agent.onrender.com/)


## Setup Steps
1. Extract this ZIP folder.
2. Place your Google Cloud Dialogflow key in this folder as **`service-account.json`**.
3. Place your Santa voice recording in this folder as **`santa-sample.wav`** (or `santa-sample.mp3`).
4. Rename `.env.example` to **`.env`** and paste:
   - `GEMINI_API_KEY` (free from https://aistudio.google.com/apikey)
   - `FISH_API_KEY` (from https://fish.audio — automatically clones `santa-sample.wav` on first reply!) OR `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID`.
5. Run:
   ```bash
   npm install
   npm start
   ```
6. Open **http://localhost:3000** in your browser.




