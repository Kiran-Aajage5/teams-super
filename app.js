const LANGS = {
  af: "Afrikaans", ar: "Arabic", bn: "Bengali", ca: "Catalan", cs: "Czech",
  da: "Danish", de: "German", el: "Greek", en: "English", es: "Spanish",
  et: "Estonian", fa: "Persian", fi: "Finnish", fr: "French", gu: "Gujarati",
  he: "Hebrew", hi: "Hindi", hr: "Croatian", hu: "Hungarian", id: "Indonesian",
  it: "Italian", ja: "Japanese", kn: "Kannada", ko: "Korean", lt: "Lithuanian",
  lv: "Latvian", ml: "Malayalam", mr: "Marathi", ms: "Malay", nl: "Dutch",
  no: "Norwegian", pa: "Punjabi", pl: "Polish", pt: "Portuguese", ro: "Romanian",
  ru: "Russian", sk: "Slovak", sl: "Slovenian", sv: "Swedish", ta: "Tamil",
  te: "Telugu", th: "Thai", tr: "Turkish", uk: "Ukrainian", ur: "Urdu",
  vi: "Vietnamese", zh: "Chinese"
};
const LANG_VARIANTS = {
  en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE", hi: "hi-IN",
  ja: "ja-JP", ko: "ko-KR", pt: "pt-PT", zh: "zh-CN", ru: "ru-RU",
  ar: "ar-SA", tr: "tr-TR"
};

const sourceLangSel = document.getElementById("sourceLang");
const targetLangSel = document.getElementById("targetLang");
const micBtn = document.getElementById("micBtn");
const localVideo = document.getElementById("localVideo");
const localCaption = document.getElementById("localCaption");
const translatedStream = document.getElementById("translatedStream");
const transcriptList = document.getElementById("transcriptList");
const ttsToggle = document.getElementById("ttsToggle");
const autoDetectToggle = document.getElementById("autoDetectToggle");
const roleSel = document.getElementById("roleSel");
const meetingIdInput = document.getElementById("meetingId");
const connectBtn = document.getElementById("connectBtn");

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition;
let mediaStream;
let speaking = false;
let peer;
let connections = []; // data connections
let calls = []; // media connections

const PEER_CONFIG = { host: 'peerjs.com', port: 443, path: '/', secure: true, debug: 2 };

function populateLangs() {
  Object.entries(LANGS).forEach(([code, name]) => {
    const o1 = document.createElement("option");
    o1.value = code; o1.textContent = name;
    const o2 = document.createElement("option");
    o2.value = code; o2.textContent = name;
    sourceLangSel.appendChild(o1); targetLangSel.appendChild(o2);
  });
  sourceLangSel.value = "en";
  targetLangSel.value = "en";
}

populateLangs();

async function startMic() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    localVideo.srcObject = mediaStream;
  } catch (err) {
    pushStatus(`Mic/Camera error: ${err.message}`, true);
    return;
  }

  if (!SpeechRecognition) {
    pushStatus("Browser does not support SpeechRecognition. Use Chromium-based browser.", true);
    return;
  }
  speaking = true;
  startRecognition();
  micBtn.textContent = "Stop Mic";

  // Share media to peers if any exist
  if (peer && connections.length) {
    connections.forEach(c => maybeCallPeer(c.peer));
  }
}

function stopMic() {
  speaking = false;
  stopRecognition();
  mediaStream && mediaStream.getTracks().forEach(t => t.stop());
  micBtn.textContent = "Start Mic";
}

micBtn.addEventListener("click", () => {
  if (speaking) stopMic(); else startMic();
});

connectBtn.addEventListener("click", () => {
  if (peer) return;
  const role = roleSel.value;
  pushStatus("Connecting to PeerJS...");
  peer = new Peer(undefined, PEER_CONFIG);
  peer.on("open", (id) => {
    if (role === "host") {
      meetingIdInput.value = id;
      pushStatus(`Hosting meeting: ${id}`);
    } else {
      const hostId = meetingIdInput.value.trim();
      if (!hostId) return pushStatus("Enter host meeting ID to join", true);
      const conn = peer.connect(hostId);
      wireConn(conn);
      conn.on("open", () => {
        pushStatus("Connected to host");
        connections.push(conn);
        maybeCallPeer(hostId);
      });
    }
  });
  peer.on("error", (err) => pushStatus(`Peer error: ${err.type || err}`, true));
  peer.on("disconnected", () => {
    pushStatus("Disconnected. Reconnecting...");
    try { peer.reconnect(); } catch {}
  });

  // Incoming connections (for host)
  peer.on("connection", (conn) => {
    wireConn(conn);
    conn.on("open", () => {
      connections.push(conn);
      pushStatus(`Participant joined: ${conn.peer}`);
      maybeCallPeer(conn.peer);
    });
  });

  // Media calls
  peer.on("call", (call) => {
    if (!mediaStream) {
      pushStatus("Grant mic/camera to share media");
    }
    call.on("stream", (remoteStream) => renderRemote(remoteStream, call.peer));
    calls.push(call);
    call.answer(mediaStream || null);
  });
});

function pushTranscript(text, src, remote) {
  const li = document.createElement("li");
  li.textContent = `[${src}] ${text}`;
  if (!remote) li.style.borderColor = "#22d3ee";
  transcriptList.prepend(li);
}

function broadcastCaption(text, lang) {
  if (!peer || !connections.length) return;
  const msg = { type: "caption", text, lang };
  connections.forEach(c => c.open && c.send(msg));
}

function pushStatus(text, isError=false) {
  const li = document.createElement("li");
  li.textContent = text;
  if (isError) li.classList.add("error");
  transcriptList.prepend(li);
}

async function translateText(text, src, target) {
  if (src === target) return text;
  try {
    const res = await fetch("https://libretranslate.com/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: text, source: src, target, format: "text" })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.translatedText || text;
  } catch (e) {
    // Fallback: MyMemory free API
    try {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${src}|${target}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const t = j?.responseData?.translatedText;
      if (t) return t;
      throw new Error("No translation");
    } catch (e2) {
      pushStatus(`Translation error: ${e.message}; fallback failed: ${e2.message}`, true);
      return text;
    }
  }
}

function renderTranslated(text) {
  const p = document.createElement("p");
  p.textContent = text;
  translatedStream.prepend(p);
}

function renderRemote(stream, peerId) {
  const wrapper = document.createElement("div");
  wrapper.className = "video-col";
  const title = document.createElement("h2");
  title.textContent = peerId || "Remote";
  const v = document.createElement("video");
  v.autoplay = true; v.playsInline = true; v.srcObject = stream;
  const cap = document.createElement("div");
  cap.className = "caption";
  wrapper.appendChild(title);
  wrapper.appendChild(v);
  wrapper.appendChild(cap);
  document.querySelector(".video-panel").appendChild(wrapper);
}

function speakIfEnabled(text, langCode) {
  if (!ttsToggle.checked) return;
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = langCode;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utter);
}

sourceLangSel.addEventListener("change", () => {
  if (speaking) restartRecognition(); else pushStatus(`Spoken language set to ${sourceLangSel.value}`);
});

targetLangSel.addEventListener("change", () => {
  pushStatus(`Translate to set to ${targetLangSel.value}`);
});

pushStatus("Ready. Choose languages and start mic.");

function wireConn(conn) {
  conn.on("data", async (msg) => {
    if (msg && msg.type === "caption") {
      const srcDetected = autoDetectToggle.checked ? (await detectLanguage(msg.text)) : null;
      const srcFinal = srcDetected || msg.lang;
      pushTranscript(msg.text, srcFinal, true);
      const translated = await translateText(msg.text, srcFinal, targetLangSel.value);
      renderTranslated(translated);
      speakIfEnabled(translated, targetLangSel.value);
      // If host, forward to others
      if (roleSel.value === "host") {
        connections.filter(c => c.peer !== conn.peer).forEach(c => c.open && c.send(msg));
      }
    }
  });
}

function maybeCallPeer(peerId) {
  if (!peer || !peerId) return;
  try {
    const call = peer.call(peerId, mediaStream || null);
    call.on("stream", (remoteStream) => renderRemote(remoteStream, peerId));
    calls.push(call);
  } catch (e) {
    // ignore
  }
}

function toSpeechLang(code) { return LANG_VARIANTS[code] || code; }
function startRecognition() {
  recognition && recognition.stop();
  recognition = new SpeechRecognition();
  recognition.lang = toSpeechLang(sourceLangSel.value);
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onresult = async (event) => {
    let interim = "";
    let finalText = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      if (res.isFinal) { finalText += res[0].transcript.trim() + " "; } else { interim += res[0].transcript; }
    }
    if (interim) {
      localCaption.textContent = interim;
      localCaption.classList.add("interim");
    }
    if (finalText) {
      localCaption.textContent = finalText;
      localCaption.classList.remove("interim");
      const srcDetected = autoDetectToggle.checked ? (await detectLanguage(finalText)) : null;
      const srcFinal = srcDetected || sourceLangSel.value;
      if (autoDetectToggle.checked && srcDetected && srcFinal !== sourceLangSel.value) {
        sourceLangSel.value = srcFinal;
        restartRecognition();
      }
      pushTranscript(finalText, srcFinal, false);
      broadcastCaption(finalText, srcFinal);
      const translated = await translateText(finalText, srcFinal, targetLangSel.value);
      renderTranslated(translated);
      speakIfEnabled(translated, targetLangSel.value);
    }
  };
  recognition.onerror = (e) => { pushStatus(`Recognition error: ${e.error}`, true); };
  recognition.onend = () => { if (speaking) { recognition.start(); } };
  recognition.start();
}
function stopRecognition() { if (recognition) recognition.stop(); }
function restartRecognition() { stopRecognition(); startRecognition(); pushStatus(`Spoken language changed to ${sourceLangSel.value}`); }

async function detectLanguage(text) {
  try {
    const res = await fetch("https://libretranslate.com/detect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: text })
    });
    if (res.ok) {
      const arr = await res.json();
      const top = Array.isArray(arr) ? arr[0] : null;
      const code = top && top.language;
      if (code && LANGS[code]) return code;
    }
  } catch (e) {}
  const t = text || "";
  if (/[\u3040-\u30ff]/.test(t)) return "ja";
  if (/[\u4e00-\u9fff]/.test(t)) return "zh";
  if (/[\uac00-\ud7af]/.test(t)) return "ko";
  if (/[\u0400-\u04FF]/.test(t)) return "ru";
  if (/[\u0900-\u097F]/.test(t)) return "hi";
  if (/[\u0600-\u06FF]/.test(t)) return "ar";
  if (/[\u0B80-\u0BFF]/.test(t)) return "ta";
  if (/[\u0C00-\u0C7F]/.test(t)) return "te";
  if (/[\u0D00-\u0D7F]/.test(t)) return "ml";
  if (/[\u0980-\u09FF]/.test(t)) return "bn";
  if (/[\u0A80-\u0AFF]/.test(t)) return "gu";
  if (/[\u0A00-\u0A7F]/.test(t)) return "pa";
  return "en";
}
