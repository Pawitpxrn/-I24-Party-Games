const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const QRCode = require('qrcode');

const { DEFAULT_BINGO_WORDS, DEFAULT_QUIZ_QUESTIONS, DEFAULT_VOTE_PROMPTS } = require('./data/content');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const FREE_CENTER_TEXT = 'FREE ☕ กาแฟฟรี';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function getLanIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateBingoCard(words) {
  const pool = words.length >= 16 ? words : [...words, ...DEFAULT_BINGO_WORDS];
  const uniquePool = [...new Set(pool)];
  const picked = shuffle(uniquePool).slice(0, 16);
  const grid = [];
  for (let i = 0; i < 16; i += 1) {
    grid.push(picked[i] || `i24 Word #${i + 1}`);
  }
  return grid;
}

const BINGO_LINES = [
  // Rows
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [8, 9, 10, 11],
  [12, 13, 14, 15],
  // Columns
  [0, 4, 8, 12],
  [1, 5, 9, 13],
  [2, 6, 10, 14],
  [3, 7, 11, 15],
  // Diagonals
  [0, 5, 10, 15],
  [3, 6, 9, 12]
];

function getWinningLines(markedSet) {
  return BINGO_LINES.filter((line) => line.every((idx) => markedSet.has(idx)));
}

function hasBingoLine(markedSet) {
  return getWinningLines(markedSet).length > 0;
}

const state = {
  mode: 'lobby', // 'lobby' | 'bingo' | 'quiz' | 'vote' | 'bomb' | 'race'
  selectedGame: 'bingo',
  players: new Map(), // playerId -> { id, name, avatar, score, card, marked: Set<number>, bingoWon: boolean }
  bingo: {
    words: [...DEFAULT_BINGO_WORDS],
    drawnWords: [],
    currentWord: null,
    winners: [], // { playerId, name, avatar, time }
    maxWinners: 3,
    autoDraw: false,
    autoIntervalSec: 8,
    nextDrawAt: 0,
    autoTimerHandle: null
  },
  quiz: {
    questions: DEFAULT_QUIZ_QUESTIONS.map((q) => ({ ...q, choices: [...q.choices] })),
    phase: 'idle', // 'idle' | 'question' | 'reveal' | 'finished'
    currentIndex: -1,
    questionStartedAt: 0,
    durationSec: 10,
    autoMode: true,
    autoRevealWaitSec: 5,
    autoNextAt: 0,
    autoTimerHandle: null,
    answers: new Map() // playerId -> { choiceIndex, answeredAt, points }
  },
  vote: {
    prompts: [...DEFAULT_VOTE_PROMPTS],
    phase: 'idle', // 'idle' | 'voting' | 'reveal' | 'finished'
    currentIndex: -1,
    votes: new Map() // voterId -> targetPlayerId
  },
  bomb: {
    phase: 'idle', // 'idle' | 'ticking' | 'exploded'
    holderId: null,
    explodeAt: 0,
    durationSec: 0,
    passLog: [],
    victim: null,
    timerHandle: null,
    minSec: 12,
    maxSec: 20
  },
  race: {
    phase: 'idle', // 'idle' | 'racing' | 'finished'
    progress: new Map(), // playerId -> { pos: number, taps: number, boostUntil: number, stunUntil: number, saboCooldownUntil: number, finishOrder: number | null }
    finishOrder: [], // array of { id, name, avatar, rank, points }
    feed: [] // latest race events (sabotage, boost, finish)
  },
  lucky: {
    currentWinner: null, // { id, name, avatar, prize, time }
    winners: [],
    drawId: null,
    prize: null,
    revealAt: 0,
    timerHandle: null,
    drawDurationSec: 13
  },
  gift: {
    totalGifts: 50,
    remaining: Array.from({ length: 50 }, (_, i) => i + 1),
    playerBoxes: new Map(), // playerId -> boxNumber (integer)
    usedPlayerIds: [],
    currentResult: null, // { playerId, playerName, playerAvatar, drawnNumber, targetNumber, time }
    history: [],
    drawId: null,
    revealAt: 0,
    drawDurationSec: 5,
    timerHandle: null
  }
};

function resetGiftPool(total, clearBoxes = false) {
  if (state.gift.timerHandle) {
    clearTimeout(state.gift.timerHandle);
    state.gift.timerHandle = null;
  }
  const n = Math.min(200, Math.max(2, Math.round(Number(total) || state.gift.totalGifts || 50)));
  state.gift.totalGifts = n;
  state.gift.remaining = Array.from({ length: n }, (_, i) => i + 1);
  if (clearBoxes) {
    state.gift.playerBoxes.clear();
  }
  state.gift.usedPlayerIds = [];
  state.gift.currentResult = null;
  state.gift.history = [];
  state.gift.drawId = null;
  state.gift.revealAt = 0;
}

const sseClients = new Set();

function stopBingoAuto() {
  if (state.bingo.autoTimerHandle) {
    clearTimeout(state.bingo.autoTimerHandle);
    state.bingo.autoTimerHandle = null;
  }
  state.bingo.autoDraw = false;
  state.bingo.nextDrawAt = 0;
}

function drawNextBingoWord() {
  if (state.bingo.winners.length >= state.bingo.maxWinners) {
    return { error: 'ครบผู้ชนะ BINGO 3 คนแล้ว! กดเริ่มรอบใหม่ได้เลย 🎉' };
  }
  const drawnSet = new Set(state.bingo.drawnWords);
  const remaining = state.bingo.words.filter((w) => !drawnSet.has(w));
  if (remaining.length === 0) {
    return { error: 'สุ่มครบทุกคำแล้ว! กดเริ่มรอบใหม่ได้เลย' };
  }
  const nextWord = remaining[Math.floor(Math.random() * remaining.length)];
  state.bingo.drawnWords.push(nextWord);
  state.bingo.currentWord = nextWord;
  return { word: nextWord };
}

function scheduleBingoAuto() {
  if (state.bingo.autoTimerHandle) {
    clearTimeout(state.bingo.autoTimerHandle);
    state.bingo.autoTimerHandle = null;
  }
  if (!state.bingo.autoDraw || state.mode !== 'bingo') {
    stopBingoAuto();
    return;
  }
  const drawnSet = new Set(state.bingo.drawnWords);
  const remainingCount = state.bingo.words.filter((w) => !drawnSet.has(w)).length;
  if (state.bingo.winners.length >= state.bingo.maxWinners || remainingCount === 0) {
    stopBingoAuto();
    return;
  }
  const intervalMs = state.bingo.autoIntervalSec * 1000;
  state.bingo.nextDrawAt = Date.now() + intervalMs;
  state.bingo.autoTimerHandle = setTimeout(() => {
    state.bingo.autoTimerHandle = null;
    if (!state.bingo.autoDraw || state.mode !== 'bingo') {
      stopBingoAuto();
      broadcastState();
      return;
    }
    const result = drawNextBingoWord();
    if (result.error) {
      stopBingoAuto();
    } else {
      scheduleBingoAuto();
    }
    broadcastState();
  }, intervalMs);
}

function stopQuizAutoTimer() {
  if (state.quiz.autoTimerHandle) {
    clearTimeout(state.quiz.autoTimerHandle);
    state.quiz.autoTimerHandle = null;
  }
  state.quiz.autoNextAt = 0;
}

function scheduleQuizRevealAndNext() {
  stopQuizAutoTimer();
  if (!state.quiz.autoMode || state.mode !== 'quiz') return;
  if (state.quiz.phase === 'question') {
    const remainingMs = Math.max(0, state.quiz.questionStartedAt + state.quiz.durationSec * 1000 - Date.now());
    state.quiz.autoNextAt = Date.now() + remainingMs;
    state.quiz.autoTimerHandle = setTimeout(() => {
      state.quiz.autoTimerHandle = null;
      if (state.mode !== 'quiz' || state.quiz.phase !== 'question') return;
      state.quiz.phase = 'reveal';
      scheduleQuizRevealAndNext();
      broadcastState();
    }, remainingMs + 50);
  } else if (state.quiz.phase === 'reveal') {
    const waitMs = state.quiz.autoRevealWaitSec * 1000;
    state.quiz.autoNextAt = Date.now() + waitMs;
    state.quiz.autoTimerHandle = setTimeout(() => {
      state.quiz.autoTimerHandle = null;
      if (state.mode !== 'quiz' || state.quiz.phase !== 'reveal') return;
      advanceQuizQuestion(false);
      broadcastState();
    }, waitMs);
  }
}

function advanceQuizQuestion(restart = false) {
  stopQuizAutoTimer();
  if (restart) {
    state.quiz.currentIndex = 0;
  } else {
    state.quiz.currentIndex += 1;
  }
  state.quiz.answers.clear();

  if (state.quiz.currentIndex >= state.quiz.questions.length) {
    state.quiz.phase = 'finished';
  } else {
    state.quiz.phase = 'question';
    state.quiz.questionStartedAt = Date.now();
    scheduleQuizRevealAndNext();
  }
}

function getPublicState() {
  const playersList = Array.from(state.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    score: p.score,
    bingoWon: p.bingoWon
  }));

  const currentQuestionRaw =
    state.quiz.currentIndex >= 0 && state.quiz.currentIndex < state.quiz.questions.length
      ? state.quiz.questions[state.quiz.currentIndex]
      : null;

  let currentQuestion = null;
  if (currentQuestionRaw) {
    currentQuestion = {
      id: currentQuestionRaw.id,
      category: currentQuestionRaw.category,
      prompt: currentQuestionRaw.prompt,
      choices: currentQuestionRaw.choices,
      ...(state.quiz.phase === 'reveal'
        ? {
            correctIndex: currentQuestionRaw.correctIndex,
            explanation: currentQuestionRaw.explanation
          }
        : {})
    };
  }

  const choiceCounts = [0, 0, 0, 0];
  for (const ans of state.quiz.answers.values()) {
    if (ans.choiceIndex >= 0 && ans.choiceIndex < 4) {
      choiceCounts[ans.choiceIndex] += 1;
    }
  }

  let countA = 0;
  let countB = 0;
  for (const choice of state.vote.votes.values()) {
    if (choice === 'A') countA += 1;
    else if (choice === 'B') countB += 1;
  }
  const currentVoteItem =
    state.vote.currentIndex >= 0 && state.vote.currentIndex < state.vote.prompts.length
      ? state.vote.prompts[state.vote.currentIndex]
      : null;

  const bombHolder = state.bomb.holderId ? state.players.get(state.bomb.holderId) : null;

  return {
    mode: state.mode,
    selectedGame: state.selectedGame,
    serverTime: Date.now(),
    players: playersList,
    settings: {
      bingoAutoIntervalSec: state.bingo.autoIntervalSec,
      quizDurationSec: state.quiz.durationSec,
      quizRevealWaitSec: state.quiz.autoRevealWaitSec,
      bombMinSec: state.bomb.minSec,
      bombMaxSec: state.bomb.maxSec,
      luckyDrawSec: state.lucky.drawDurationSec
    },
    bingo: {
      totalWords: state.bingo.words.length,
      words: state.bingo.words,
      drawnWords: state.bingo.drawnWords,
      currentWord: state.bingo.currentWord,
      winners: state.bingo.winners,
      maxWinners: state.bingo.maxWinners,
      autoDraw: state.bingo.autoDraw,
      autoIntervalSec: state.bingo.autoIntervalSec,
      nextDrawAt: state.bingo.nextDrawAt
    },
    quiz: {
      totalQuestions: state.quiz.questions.length,
      phase: state.quiz.phase,
      currentIndex: state.quiz.currentIndex,
      questionStartedAt: state.quiz.questionStartedAt,
      durationSec: state.quiz.durationSec,
      autoMode: state.quiz.autoMode,
      autoNextAt: state.quiz.autoNextAt,
      answeredCount: state.quiz.answers.size,
      choiceCounts,
      currentQuestion,
      leaderboard: [...playersList].sort((a, b) => b.score - a.score)
    },
    vote: {
      totalPrompts: state.vote.prompts.length,
      phase: state.vote.phase,
      currentIndex: state.vote.currentIndex,
      currentQuestion: currentVoteItem,
      votedCount: state.vote.votes.size,
      countA: state.vote.phase === 'reveal' ? countA : 0,
      countB: state.vote.phase === 'reveal' ? countB : 0
    },
    bomb: {
      phase: state.bomb.phase,
      holder: bombHolder ? { id: bombHolder.id, name: bombHolder.name, avatar: bombHolder.avatar } : null,
      explodeAt: state.bomb.explodeAt,
      durationSec: state.bomb.durationSec,
      passLog: state.bomb.passLog.slice(-8),
      victim: state.bomb.victim
    },
    race: {
      phase: state.race.phase,
      runners: playersList.map((p) => {
        const r = state.race.progress.get(p.id) || { pos: 0, taps: 0, boostUntil: 0, stunUntil: 0, saboCooldownUntil: 0 };
        return {
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          pos: Math.min(100, Math.round(r.pos)),
          isBoosted: r.boostUntil > Date.now(),
          isStunned: r.stunUntil > Date.now()
        };
      }),
      finishOrder: state.race.finishOrder,
      feed: state.race.feed.slice(-6)
    },
    lucky: (() => {
      const isDrawing = Boolean(state.lucky.revealAt && Date.now() < state.lucky.revealAt);
      return {
        isDrawing,
        drawId: state.lucky.drawId,
        prize: state.lucky.prize,
        revealAt: state.lucky.revealAt,
        currentWinner: isDrawing ? null : state.lucky.currentWinner,
        winners: isDrawing ? state.lucky.winners.slice(0, -1) : state.lucky.winners
      };
    })(),
    gift: (() => {
      const isDrawing = Boolean(state.gift.revealAt && Date.now() < state.gift.revealAt);
      const revealedHistory = isDrawing ? state.gift.history.slice(0, -1) : state.gift.history;
      const registeredBoxes = Array.from(state.gift.playerBoxes.entries())
        .map(([pid, boxNumber]) => {
          const p = state.players.get(pid);
          return p ? { playerId: pid, playerName: p.name, playerAvatar: p.avatar, boxNumber } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.boxNumber - b.boxNumber);
      const usingRegistered = registeredBoxes.length > 0;
      const remainingCount = usingRegistered
        ? Math.max(0, registeredBoxes.length - revealedHistory.length)
        : state.gift.remaining.length;
      return {
        totalGifts: usingRegistered ? registeredBoxes.length : state.gift.totalGifts,
        remainingCount,
        usingRegistered,
        registeredCount: registeredBoxes.length,
        registeredBoxes,
        usedPlayerIds: isDrawing ? state.gift.usedPlayerIds.slice(0, -1) : state.gift.usedPlayerIds,
        isDrawing,
        drawId: state.gift.drawId,
        revealAt: state.gift.revealAt,
        currentResult: isDrawing ? null : state.gift.currentResult,
        history: revealedHistory
      };
    })()
  };
}

function getPlayerPrivateState(playerId) {
  const p = state.players.get(playerId);
  if (!p) return null;
  const myAnswer = state.quiz.answers.get(playerId) || null;
  const myRace = state.race.progress.get(playerId) || null;
  return {
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    score: p.score,
    card: p.card,
    marked: Array.from(p.marked),
    bingoWon: p.bingoWon,
    hasBingoLine: hasBingoLine(p.marked),
    winningLines: getWinningLines(p.marked),
    myAnswer,
    myVote: state.vote.votes.get(playerId) || null,
    myRace: myRace
      ? {
          pos: Math.min(100, Math.round(myRace.pos)),
          taps: myRace.taps,
          boostReady: myRace.taps >= 8 && myRace.boostUntil <= Date.now(),
          boostActive: myRace.boostUntil > Date.now(),
          stunActive: myRace.stunUntil > Date.now(),
          saboReady: myRace.saboCooldownUntil <= Date.now(),
          saboCooldownSec: Math.max(0, Math.ceil((myRace.saboCooldownUntil - Date.now()) / 1000))
        }
      : null
  };
}

function broadcastState() {
  const payload = `data: ${JSON.stringify({ type: 'state', state: getPublicState() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

let raceBroadcastTimer = null;
function scheduleRaceBroadcast() {
  if (raceBroadcastTimer) return;
  raceBroadcastTimer = setTimeout(() => {
    raceBroadcastTimer = null;
    broadcastState();
  }, 100);
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  const raw = (typeof fwd === 'string' && fwd.split(',')[0].trim())
    || (typeof req.headers['x-real-ip'] === 'string' && req.headers['x-real-ip'].trim())
    || req.socket?.remoteAddress
    || '';
  let ip = raw.replace(/^::ffff:/, '').toLowerCase();
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') return '127.0.0.1';
  // Group IPv6 addresses by /64 prefix so two browsers using privacy extensions
  // on the same device/network still match as the same network.
  if (ip.includes(':')) {
    const clean = ip.split('%')[0];
    const parts = clean.split('::');
    let groups = [];
    if (parts.length === 2) {
      const left = parts[0] ? parts[0].split(':') : [];
      const right = parts[1] ? parts[1].split(':') : [];
      const missing = Math.max(0, 8 - left.length - right.length);
      groups = [...left, ...Array(missing).fill('0'), ...right];
    } else {
      groups = clean.split(':');
    }
    return groups.slice(0, 4).map((g) => g.padStart(4, '0')).join(':') + '::/64';
  }
  return ip;
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 256) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const normalized = path.normalize(safePath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, normalized);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    // SSE stream
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      res.write(`data: ${JSON.stringify({ type: 'state', state: getPublicState() })}\n\n`);
      sseClients.add(res);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    // Network info for QR code
    if (req.method === 'GET' && pathname === '/api/info') {
      const lanIp = getLanIp();
      const hostHeader = req.headers.host || `localhost:${PORT}`;
      const isLocalhost = hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1');
      const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const joinBase = isLocalhost ? `http://${lanIp}:${PORT}` : `${proto}://${hostHeader}`;
      return sendJson(res, 200, {
        lanIp,
        port: PORT,
        joinUrl: `${joinBase}/?role=player`
      });
    }

    // QR SVG generator
    if (req.method === 'GET' && pathname === '/api/qr') {
      const text = url.searchParams.get('text') || `http://${getLanIp()}:${PORT}/?role=player`;
      const svg = await QRCode.toString(text, {
        type: 'svg',
        margin: 2,
        width: 240,
        color: { dark: '#0f172a', light: '#ffffff' }
      });
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      return res.end(svg);
    }

    // Public + optional player state
    if (req.method === 'GET' && pathname === '/api/state') {
      const playerId = url.searchParams.get('playerId');
      return sendJson(res, 200, {
        state: getPublicState(),
        player: playerId ? getPlayerPrivateState(playerId) : null
      });
    }

    // Player join or reconnect (Anti-cheat: 1 device, 1 IP, 1 player)
    if (req.method === 'POST' && pathname === '/api/join') {
      const body = await parseJsonBody(req);
      const cookies = parseCookies(req);
      const cookieDeviceId = typeof cookies.i24_device === 'string' ? cookies.i24_device.trim().slice(0, 64) : '';
      const bodyDeviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 64) : '';
      const deviceId = cookieDeviceId || bodyDeviceId;
      const clientIp = getClientIp(req);

      const existingId = typeof body.playerId === 'string' ? body.playerId.trim() : '';
      if (existingId && state.players.has(existingId)) {
        const existing = state.players.get(existingId);
        if (typeof body.name === 'string' && body.name.trim()) {
          const nextName = body.name.trim().slice(0, 24);
          const dupName = Array.from(state.players.values()).some(
            (p) => p.id !== existingId && p.name.toLowerCase() === nextName.toLowerCase()
          );
          if (dupName) {
            return sendJson(res, 409, { error: 'ชื่อนี้มีคนใช้แล้ว กรุณาใช้ชื่ออื่นนะ' });
          }
          existing.name = nextName;
        }
        if (typeof body.avatar === 'string' && body.avatar.trim()) {
          existing.avatar = body.avatar.trim().slice(0, 4);
        }
        broadcastState();
        return sendJson(res, 200, { player: getPlayerPrivateState(existingId), state: getPublicState() });
      }

      const name = (typeof body.name === 'string' ? body.name.trim() : '').slice(0, 24);
      if (!name) {
        return sendJson(res, 400, { error: 'กรุณาใส่ชื่อเล่นก่อนเข้าเกม' });
      }

      for (const p of state.players.values()) {
        if (deviceId && p.deviceId && (p.deviceId === cookieDeviceId || p.deviceId === bodyDeviceId)) {
          return sendJson(res, 409, {
            error: 'เครื่องนี้เข้าร่วมเกมไปแล้ว (กติกา: 1 เครื่อง 1 เน็ต 1 ผู้เล่นเท่านั้น) 🚫'
          });
        }
        if (clientIp && p.ip && p.ip === clientIp) {
          return sendJson(res, 409, {
            error: 'เครือข่ายนี้ (IP) เข้าร่วมเกมไปแล้ว (กติกา: 1 เครื่อง 1 เน็ต 1 ผู้เล่นเท่านั้น) 🚫'
          });
        }
        if (p.name.toLowerCase() === name.toLowerCase()) {
          return sendJson(res, 409, { error: 'ชื่อนี้มีคนใช้แล้ว กรุณาใช้ชื่ออื่นนะ' });
        }
      }

      const avatar = (typeof body.avatar === 'string' && body.avatar.trim()) || '🧑‍💻';
      const id = crypto.randomUUID();
      const finalDeviceId = deviceId || crypto.randomUUID();
      const player = {
        id,
        name,
        avatar: avatar.slice(0, 4),
        score: 0,
        card: generateBingoCard(state.bingo.words),
        marked: new Set(),
        bingoWon: false,
        deviceId: finalDeviceId,
        ip: clientIp
      };
      state.players.set(id, player);
      broadcastState();
      return sendJson(
        res,
        200,
        { player: getPlayerPrivateState(id), state: getPublicState() },
        { 'Set-Cookie': `i24_device=${encodeURIComponent(finalDeviceId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400` }
      );
    }

    // Player: toggle Bingo tile
    if (req.method === 'POST' && pathname === '/api/player/bingo/toggle') {
      const body = await parseJsonBody(req);
      const player = state.players.get(body.playerId);
      const index = Number(body.index);
      if (!player || !Number.isInteger(index) || index < 0 || index > 15) {
        return sendJson(res, 400, { error: 'Invalid player or cell index' });
      }
      if (player.marked.has(index)) {
        player.marked.delete(index);
      } else {
        player.marked.add(index);
      }
      return sendJson(res, 200, { player: getPlayerPrivateState(player.id) });
    }

    // Player: claim BINGO!
    if (req.method === 'POST' && pathname === '/api/player/bingo/claim') {
      const body = await parseJsonBody(req);
      const player = state.players.get(body.playerId);
      if (!player) {
        return sendJson(res, 404, { error: 'ไม่พบข้อมูลผู้เล่น' });
      }
      if (!hasBingoLine(player.marked)) {
        return sendJson(res, 400, { error: 'ยังไม่ครบ 4 ช่องเรียงกัน (แนวนอน/แนวตั้ง/ทแยง) นะ!' });
      }
      const drawnSet = new Set(state.bingo.drawnWords);
      const validWin = BINGO_LINES.some((line) =>
        line.every((idx) => player.marked.has(idx) && drawnSet.has(player.card[idx]))
      );
      if (!validWin) {
        return sendJson(res, 400, { error: 'มีบางช่องที่ Host ยังไม่ได้สุ่มออกนะ อย่าแอบโกงสิ! 👀' });
      }
      if (!player.bingoWon) {
        if (state.bingo.winners.length >= state.bingo.maxWinners) {
          return sendJson(res, 400, { error: 'ครบผู้ชนะ BINGO 3 คนแล้ว! รอรอบใหม่นะ 🎉' });
        }
        player.bingoWon = true;
        player.score += 1000;
        state.bingo.winners.push({
          playerId: player.id,
          name: player.name,
          avatar: player.avatar,
          time: new Date().toLocaleTimeString('th-TH', { hour12: false })
        });
        if (state.bingo.winners.length >= state.bingo.maxWinners) {
          stopBingoAuto();
        }
        broadcastState();
      }
      return sendJson(res, 200, { ok: true, player: getPlayerPrivateState(player.id) });
    }

    // Player: submit Quiz answer
    if (req.method === 'POST' && pathname === '/api/player/quiz/answer') {
      const body = await parseJsonBody(req);
      const player = state.players.get(body.playerId);
      const choiceIndex = Number(body.choiceIndex);
      if (!player || !Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) {
        return sendJson(res, 400, { error: 'Invalid answer' });
      }
      if (state.mode !== 'quiz' || state.quiz.phase !== 'question') {
        return sendJson(res, 400, { error: 'หมดเวลาตอบหรือยังไม่เริ่มข้อนี้' });
      }
      if (state.quiz.answers.has(player.id)) {
        return sendJson(res, 200, { player: getPlayerPrivateState(player.id) });
      }

      const elapsedMs = Math.max(0, Date.now() - state.quiz.questionStartedAt);
      const maxMs = state.quiz.durationSec * 1000;
      if (elapsedMs > maxMs) {
        return sendJson(res, 400, { error: 'หมดเวลาตอบข้อนี้แล้ว!' });
      }
      const question = state.quiz.questions[state.quiz.currentIndex];
      const isCorrect = question && choiceIndex === question.correctIndex;

      let points = 0;
      if (isCorrect) {
        const speedRatio = Math.max(0, 1 - elapsedMs / maxMs);
        points = Math.round(500 + 500 * speedRatio);
        player.score += points;
      }
      state.quiz.answers.set(player.id, {
        choiceIndex,
        answeredAt: Date.now(),
        points,
        isCorrect
      });
      if (state.race.phase === 'finished') {
        if (raceBroadcastTimer) {
          clearTimeout(raceBroadcastTimer);
          raceBroadcastTimer = null;
        }
        broadcastState();
      } else {
        scheduleRaceBroadcast();
      }
      return sendJson(res, 200, { player: getPlayerPrivateState(player.id) });
    }

    // Player: cast Vote (Majority Rules A or B)
    if (req.method === 'POST' && pathname === '/api/player/vote/cast') {
      const body = await parseJsonBody(req);
      const player = state.players.get(body.playerId);
      const choice = body.choice;
      if (!player || !['A', 'B'].includes(choice)) {
        return sendJson(res, 400, { error: 'กรุณาเลือกฝั่ง A หรือ B' });
      }
      if (state.mode !== 'vote' || state.vote.phase !== 'voting') {
        return sendJson(res, 400, { error: 'ยังไม่เปิดให้เลือกในรอบนี้' });
      }
      state.vote.votes.set(player.id, choice);
      if (state.race.phase === 'finished') {
        if (raceBroadcastTimer) {
          clearTimeout(raceBroadcastTimer);
          raceBroadcastTimer = null;
        }
        broadcastState();
      } else {
        scheduleRaceBroadcast();
      }
      return sendJson(res, 200, { player: getPlayerPrivateState(player.id) });
    }

    // Player: pass Bomb (Prod Bug)
    if (req.method === 'POST' && pathname === '/api/player/bomb/pass') {
      const body = await parseJsonBody(req);
      const player = state.players.get(body.playerId);
      const target = state.players.get(body.targetId);
      if (!player || !target || player.id === target.id) {
        return sendJson(res, 400, { error: 'เลือกเพื่อนคนอื่นเพื่อโยนระเบิด!' });
      }
      if (state.mode !== 'bomb' || state.bomb.phase !== 'ticking') {
        return sendJson(res, 400, { error: 'ระเบิดยังไม่เริ่มทำงานหรือระเบิดไปแล้ว!' });
      }
      if (state.bomb.holderId !== player.id) {
        return sendJson(res, 400, { error: 'ตอนนี้ระเบิดไม่ได้อยู่ที่คุณ!' });
      }
      state.bomb.holderId = target.id;
      state.bomb.passLog.push(`${player.avatar} ${player.name} ➔ ${target.avatar} ${target.name}`);
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    // Player: Race action ('run' | 'boost' | 'sabotage')
    if (req.method === 'POST' && pathname === '/api/player/race/action') {
      const body = await parseJsonBody(req);
      const player = state.players.get(body.playerId);
      const action = body.action;
      if (!player || !['run', 'boost', 'sabotage'].includes(action)) {
        return sendJson(res, 400, { error: 'Invalid race action' });
      }
      if (state.mode !== 'race' || state.race.phase !== 'racing') {
        return sendJson(res, 400, { error: 'การแข่งขันยังไม่เริ่มหรือจบไปแล้ว!' });
      }
      let r = state.race.progress.get(player.id);
      if (!r) {
        r = { pos: 0, taps: 0, boostUntil: 0, stunUntil: 0, saboCooldownUntil: 0 };
        state.race.progress.set(player.id, r);
      }
      if (r.pos >= 100) {
        return sendJson(res, 200, { player: getPlayerPrivateState(player.id) });
      }

      const now = Date.now();
      if (action === 'run') {
        const step = r.stunUntil > now ? 0.3 : r.boostUntil > now ? 1.6 : 0.8;
        r.pos = Math.min(100, r.pos + step);
        r.taps += 1;
      } else if (action === 'boost') {
        if (r.taps < 8) {
          return sendJson(res, 400, { error: 'กดวิ่งให้ครบ 8 ครั้งก่อนถึงจะใช้กาแฟ Turbo ได้!' });
        }
        r.taps = 0;
        r.boostUntil = now + 3000;
        state.race.feed.push(`☕ ${player.avatar} ${player.name} โด๊ปกาแฟ Turbo x2!`);
      } else if (action === 'sabotage') {
        if (r.saboCooldownUntil > now) {
          return sendJson(res, 400, { error: 'ปุ่มกันซีนกำลังคูลดาวน์ รอแป๊บ!' });
        }
        // Find current leader (other than self) who hasn't finished
        let leaderId = null;
        let leaderPos = -1;
        for (const [pid, pr] of state.race.progress.entries()) {
          if (pid !== player.id && pr.pos < 100 && pr.pos > leaderPos) {
            leaderPos = pr.pos;
            leaderId = pid;
          }
        }
        if (!leaderId) {
          return sendJson(res, 400, { error: 'ยังไม่มีเพื่อนให้นำหน้าให้กันซีน!' });
        }
        const targetRunner = state.race.progress.get(leaderId);
        const targetPlayer = state.players.get(leaderId);
        targetRunner.pos = Math.max(0, targetRunner.pos - 8);
        targetRunner.stunUntil = now + 2200;
        r.saboCooldownUntil = now + 4500;
        if (targetPlayer) {
          state.race.feed.push(`🍌 ${player.avatar} ${player.name} กันซีน ${targetPlayer.avatar} ${targetPlayer.name} ถอยหลัง -8%!`);
        }
      }

      // Check finish
      if (r.pos >= 100 && !state.race.finishOrder.some((f) => f.id === player.id)) {
        const rank = state.race.finishOrder.length + 1;
        const ptsMap = [500, 300, 150];
        const pts = ptsMap[rank - 1] || 50;
        player.score += pts;
        state.race.finishOrder.push({
          id: player.id,
          name: player.name,
          avatar: player.avatar,
          rank,
          points: pts
        });
        state.race.feed.push(`🏁 ${player.avatar} ${player.name} เข้าเส้นชัยอันดับที่ ${rank}! (+${pts} pts)`);
        const totalRunners = state.players.size;
        if (state.race.finishOrder.length >= Math.min(3, totalRunners)) {
          state.race.phase = 'finished';
        }
      }

      if (state.race.phase === 'finished') {
        if (raceBroadcastTimer) {
          clearTimeout(raceBroadcastTimer);
          raceBroadcastTimer = null;
        }
        broadcastState();
      } else {
        scheduleRaceBroadcast();
      }
      return sendJson(res, 200, { player: getPlayerPrivateState(player.id) });
    }

    // Host: select upcoming game (without starting it yet)
    if (req.method === 'POST' && pathname === '/api/host/select-game') {
      const body = await parseJsonBody(req);
      if (!['bingo', 'quiz', 'vote', 'bomb', 'race', 'lucky', 'gift'].includes(body.game)) {
        return sendJson(res, 400, { error: 'Invalid game' });
      }
      state.selectedGame = body.game;
      state.mode = 'lobby';
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: change mode
    if (req.method === 'POST' && pathname === '/api/host/mode') {
      const body = await parseJsonBody(req);
      if (!['lobby', 'bingo', 'quiz', 'vote', 'bomb', 'race', 'lucky', 'gift'].includes(body.mode)) {
        return sendJson(res, 400, { error: 'Invalid mode' });
      }
      state.mode = body.mode;
      if (state.mode !== 'bingo') stopBingoAuto();
      if (state.mode !== 'quiz') stopQuizAutoTimer();
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Bingo draw next word
    if (req.method === 'POST' && pathname === '/api/host/bingo/draw') {
      const result = drawNextBingoWord();
      if (result.error) {
        stopBingoAuto();
        return sendJson(res, 400, { error: result.error });
      }
      if (state.bingo.autoDraw) {
        scheduleBingoAuto();
      }
      broadcastState();
      return sendJson(res, 200, { currentWord: result.word, state: getPublicState() });
    }

    // Host: Update customizable game timer settings
    if (req.method === 'POST' && pathname === '/api/host/settings') {
      const body = await parseJsonBody(req);
      const clamp = (v, min, max, fallback) => {
        const n = Math.round(Number(v));
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
      };
      if (body.bingoAutoIntervalSec !== undefined) {
        state.bingo.autoIntervalSec = clamp(body.bingoAutoIntervalSec, 3, 60, state.bingo.autoIntervalSec);
        if (state.bingo.autoDraw) scheduleBingoAuto();
      }
      if (body.quizDurationSec !== undefined) {
        state.quiz.durationSec = clamp(body.quizDurationSec, 5, 60, state.quiz.durationSec);
      }
      if (body.quizRevealWaitSec !== undefined) {
        state.quiz.autoRevealWaitSec = clamp(body.quizRevealWaitSec, 2, 30, state.quiz.autoRevealWaitSec);
      }
      if (body.bombMinSec !== undefined) {
        state.bomb.minSec = clamp(body.bombMinSec, 5, 60, state.bomb.minSec);
      }
      if (body.bombMaxSec !== undefined) {
        state.bomb.maxSec = clamp(body.bombMaxSec, state.bomb.minSec, 90, state.bomb.maxSec);
      }
      if (state.bomb.maxSec < state.bomb.minSec) {
        state.bomb.maxSec = state.bomb.minSec;
      }
      if (body.luckyDrawSec !== undefined) {
        state.lucky.drawDurationSec = clamp(body.luckyDrawSec, 3, 30, state.lucky.drawDurationSec);
      }
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Bingo toggle auto-draw
    if (req.method === 'POST' && pathname === '/api/host/bingo/auto') {
      const body = await parseJsonBody(req);
      const allowedIntervals = [5, 8, 10, 12, 15];
      if (body.intervalSec !== undefined && allowedIntervals.includes(Number(body.intervalSec))) {
        state.bingo.autoIntervalSec = Number(body.intervalSec);
      }
      const enable = Boolean(body.enabled);
      if (enable) {
        if (state.bingo.winners.length >= state.bingo.maxWinners) {
          return sendJson(res, 400, { error: 'ครบผู้ชนะ BINGO 3 คนแล้ว! กดเริ่มรอบใหม่ก่อนนะ' });
        }
        state.bingo.autoDraw = true;
        // Draw immediately if nothing drawn yet so the host sees instant feedback
        if (state.bingo.drawnWords.length === 0) {
          drawNextBingoWord();
        }
        scheduleBingoAuto();
      } else {
        stopBingoAuto();
      }
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Bingo reset round
    if (req.method === 'POST' && pathname === '/api/host/bingo/reset') {
      stopBingoAuto();
      state.bingo.drawnWords = [];
      state.bingo.currentWord = null;
      state.bingo.winners = [];
      for (const player of state.players.values()) {
        player.card = generateBingoCard(state.bingo.words);
        player.marked = new Set();
        player.bingoWon = false;
      }
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Add custom Bingo word
    if (req.method === 'POST' && pathname === '/api/host/bingo/words') {
      const body = await parseJsonBody(req);
      const word = (typeof body.word === 'string' ? body.word.trim() : '').slice(0, 80);
      if (!word) {
        return sendJson(res, 400, { error: 'กรุณาพิมพ์คำที่ต้องการเพิ่ม' });
      }
      if (!state.bingo.words.includes(word)) {
        state.bingo.words.unshift(word);
        broadcastState();
      }
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Quiz start / next
    if (req.method === 'POST' && pathname === '/api/host/quiz/next') {
      const body = await parseJsonBody(req);
      advanceQuizQuestion(Boolean(body.restart));
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Quiz toggle auto mode
    if (req.method === 'POST' && pathname === '/api/host/quiz/auto') {
      const body = await parseJsonBody(req);
      state.quiz.autoMode = Boolean(body.enabled);
      if (state.quiz.autoMode) {
        scheduleQuizRevealAndNext();
      } else {
        stopQuizAutoTimer();
      }
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Quiz reveal answer
    if (req.method === 'POST' && pathname === '/api/host/quiz/reveal') {
      if (state.quiz.phase === 'question') {
        state.quiz.phase = 'reveal';
        scheduleQuizRevealAndNext();
        broadcastState();
      }
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Quiz clear all questions (to build custom set)
    if (req.method === 'POST' && pathname === '/api/host/quiz/clear') {
      stopQuizAutoTimer();
      state.quiz.questions = [];
      state.quiz.phase = 'idle';
      state.quiz.currentIndex = -1;
      state.quiz.answers.clear();
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Quiz add custom question
    if (req.method === 'POST' && pathname === '/api/host/quiz/question') {
      const body = await parseJsonBody(req);
      const prompt = (typeof body.prompt === 'string' ? body.prompt.trim() : '').slice(0, 200);
      const choices = Array.isArray(body.choices)
        ? body.choices.map((c) => String(c).trim().slice(0, 100)).filter(Boolean)
        : [];
      const correctIndex = Number(body.correctIndex);
      if (!prompt || choices.length !== 4 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
        return sendJson(res, 400, { error: 'กรุณากรอกคำถาม ตัวเลือก 4 ข้อ และระบุข้อที่ถูก' });
      }
      state.quiz.questions.push({
        id: `custom-${Date.now()}`,
        category: (typeof body.category === 'string' && body.category.trim()) || 'คำถามทีมเรา',
        prompt,
        choices,
        correctIndex,
        explanation: (typeof body.explanation === 'string' ? body.explanation.trim() : '') || 'ฮาๆ กันไปครับทีมงาน!'
      });
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Vote add custom question / clear
    if (req.method === 'POST' && pathname === '/api/host/vote/question') {
      const body = await parseJsonBody(req);
      const prompt = (typeof body.prompt === 'string' ? body.prompt.trim() : '').slice(0, 200);
      const optionA = (typeof body.optionA === 'string' ? body.optionA.trim() : '').slice(0, 100);
      const optionB = (typeof body.optionB === 'string' ? body.optionB.trim() : '').slice(0, 100);
      if (!prompt || !optionA || !optionB) {
        return sendJson(res, 400, { error: 'กรุณากรอกคำถามและตัวเลือกฝั่ง A / B ให้ครบ' });
      }
      state.vote.prompts.push({ prompt, optionA, optionB });
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    if (req.method === 'POST' && pathname === '/api/host/vote/clear') {
      state.vote.prompts = [];
      state.vote.phase = 'idle';
      state.vote.currentIndex = -1;
      state.vote.votes.clear();
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Vote next / reveal
    if (req.method === 'POST' && pathname === '/api/host/vote/next') {
      const body = await parseJsonBody(req);
      if (body.restart) {
        state.vote.currentIndex = 0;
      } else {
        state.vote.currentIndex += 1;
      }
      state.vote.votes.clear();
      if (state.vote.currentIndex >= state.vote.prompts.length) {
        state.vote.phase = 'finished';
      } else {
        state.vote.phase = 'voting';
      }
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    if (req.method === 'POST' && pathname === '/api/host/vote/reveal') {
      if (state.vote.phase === 'voting') {
        state.vote.phase = 'reveal';
        let cA = 0;
        let cB = 0;
        for (const ch of state.vote.votes.values()) {
          if (ch === 'A') cA += 1;
          else if (ch === 'B') cB += 1;
        }
        if (cA > 0 || cB > 0) {
          for (const [pid, ch] of state.vote.votes.entries()) {
            const won = (cA > cB && ch === 'A') || (cB > cA && ch === 'B') || (cA === cB);
            if (won && state.players.has(pid)) {
              state.players.get(pid).score += 250;
            }
          }
        }
        broadcastState();
      }
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Bomb start / reset
    if (req.method === 'POST' && pathname === '/api/host/bomb/start') {
      const playersArr = Array.from(state.players.values());
      if (playersArr.length < 2) {
        return sendJson(res, 400, { error: 'ต้องมีผู้เล่นอย่างน้อย 2 คนถึงจะโยนระเบิดกันได้!' });
      }
      if (state.bomb.timerHandle) {
        clearTimeout(state.bomb.timerHandle);
      }
      const starter = playersArr[Math.floor(Math.random() * playersArr.length)];
      const minSec = Math.max(5, state.bomb.minSec);
      const maxSec = Math.max(minSec, state.bomb.maxSec);
      const durationSec = minSec + Math.floor(Math.random() * (maxSec - minSec + 1));
      state.bomb.phase = 'ticking';
      state.bomb.holderId = starter.id;
      state.bomb.durationSec = durationSec;
      state.bomb.explodeAt = Date.now() + durationSec * 1000;
      state.bomb.passLog = [`💣 เริ่มต้นที่ ${starter.avatar} ${starter.name}!`];
      state.bomb.victim = null;

      state.bomb.timerHandle = setTimeout(() => {
        if (state.bomb.phase !== 'ticking') return;
        const victim = state.players.get(state.bomb.holderId);
        state.bomb.phase = 'exploded';
        state.bomb.victim = victim
          ? { id: victim.id, name: victim.name, avatar: victim.avatar }
          : null;
        for (const p of state.players.values()) {
          if (!victim || p.id !== victim.id) {
            p.score += 300;
          }
        }
        state.bomb.timerHandle = null;
        broadcastState();
      }, durationSec * 1000);

      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    if (req.method === 'POST' && pathname === '/api/host/bomb/reset') {
      if (state.bomb.timerHandle) {
        clearTimeout(state.bomb.timerHandle);
        state.bomb.timerHandle = null;
      }
      state.bomb.phase = 'idle';
      state.bomb.holderId = null;
      state.bomb.explodeAt = 0;
      state.bomb.passLog = [];
      state.bomb.victim = null;
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Race start / reset
    if (req.method === 'POST' && pathname === '/api/host/race/start') {
      if (state.players.size < 1) {
        return sendJson(res, 400, { error: 'ต้องมีผู้เล่นอย่างน้อย 1 คนในห้อง!' });
      }
      state.race.phase = 'racing';
      state.race.progress.clear();
      state.race.finishOrder = [];
      state.race.feed = ['🏁 ออกตัวแล้ว! รัวปุ่มวิ่ง + กดกันซีนได้เลย!'];
      for (const p of state.players.values()) {
        state.race.progress.set(p.id, {
          pos: 0,
          taps: 0,
          boostUntil: 0,
          stunUntil: 0,
          saboCooldownUntil: Date.now() + 2000
        });
      }
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    if (req.method === 'POST' && pathname === '/api/host/race/reset') {
      state.race.phase = 'idle';
      state.race.progress.clear();
      state.race.finishOrder = [];
      state.race.feed = [];
      if (state.lucky.timerHandle) {
        clearTimeout(state.lucky.timerHandle);
        state.lucky.timerHandle = null;
      }
      state.lucky.currentWinner = null;
      state.lucky.winners = [];
      state.lucky.drawId = null;
      state.lucky.prize = null;
      state.lucky.revealAt = 0;
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Lucky Draw
    if (req.method === 'POST' && pathname === '/api/host/lucky/draw') {
      const body = await parseJsonBody(req);
      const prize = (typeof body.prize === 'string' && body.prize.trim()) || '🎁 ของรางวัลพิเศษ';
      const excludeWinners = body.excludeWinners !== false;
      const wonIds = new Set(state.lucky.winners.map((w) => w.id));
      const allPlayers = Array.from(state.players.values());
      const pool = excludeWinners ? allPlayers.filter((p) => !wonIds.has(p.id)) : allPlayers;

      if (state.lucky.revealAt && Date.now() < state.lucky.revealAt) {
        return sendJson(res, 400, { error: 'กำลังสุ่มรางวัลอยู่ รอสักครู่นะ!' });
      }
      if (allPlayers.length === 0) {
        return sendJson(res, 400, { error: 'ยังไม่มีผู้เล่นในห้องเลย! ให้เพื่อนสแกน QR เข้ามาก่อนนะ' });
      }
      if (pool.length === 0) {
        return sendJson(res, 400, { error: 'ทุกคนในห้องได้รางวัลครบแล้ว! กด "ล้างรายชื่อผู้โชคดี" เพื่อสุ่มใหม่ได้' });
      }

      const picked = pool[Math.floor(Math.random() * pool.length)];
      const winner = {
        id: picked.id,
        name: picked.name,
        avatar: picked.avatar,
        prize: prize.slice(0, 60),
        time: new Date().toLocaleTimeString('th-TH', { hour12: false })
      };
      if (state.lucky.timerHandle) {
        clearTimeout(state.lucky.timerHandle);
        state.lucky.timerHandle = null;
      }
      const drawDurationMs = state.lucky.drawDurationSec * 1000;
      state.lucky.drawId = Date.now();
      state.lucky.prize = winner.prize;
      state.lucky.revealAt = Date.now() + drawDurationMs;
      state.lucky.currentWinner = winner;
      state.lucky.winners.push(winner);
      state.lucky.timerHandle = setTimeout(() => {
        state.lucky.timerHandle = null;
        broadcastState();
      }, drawDurationMs + 50);
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    if (req.method === 'POST' && pathname === '/api/host/lucky/reset') {
      if (state.lucky.timerHandle) {
        clearTimeout(state.lucky.timerHandle);
        state.lucky.timerHandle = null;
      }
      if (state.lucky.timerHandle) {
        clearTimeout(state.lucky.timerHandle);
        state.lucky.timerHandle = null;
      }
      state.lucky.currentWinner = null;
      state.lucky.winners = [];
      state.lucky.drawId = null;
      state.lucky.prize = null;
      state.lucky.revealAt = 0;
      state.lucky.drawId = null;
      state.lucky.prize = null;
      state.lucky.revealAt = 0;
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Player: register own Gift Exchange sticker number
    if (req.method === 'POST' && pathname === '/api/player/gift/register') {
      const body = await parseJsonBody(req);
      const player = state.players.get(body.playerId);
      if (!player) {
        return sendJson(res, 404, { error: 'ไม่พบข้อมูลผู้เล่น' });
      }
      if (state.gift.history.length > 0 || (state.gift.revealAt && Date.now() < state.gift.revealAt)) {
        return sendJson(res, 400, { error: 'เริ่มจับฉลากไปแล้ว ไม่สามารถแก้เลขกล่องได้นะ!' });
      }
      const boxNumber = Number(body.boxNumber);
      if (!Number.isInteger(boxNumber) || boxNumber < 1 || boxNumber > 999) {
        return sendJson(res, 400, { error: 'กรุณาใส่เลขสติ๊กเกอร์บนกล่อง (ตัวเลข 1–999)' });
      }
      for (const [pid, num] of state.gift.playerBoxes.entries()) {
        if (pid !== player.id && num === boxNumber) {
          return sendJson(res, 409, { error: `เบอร์กล่อง ${boxNumber} มีคนลงทะเบียนแล้ว กรุณาตรวจสติ๊กเกอร์ของคุณอีกทีนะ!` });
        }
      }
      state.gift.playerBoxes.set(player.id, boxNumber);
      broadcastState();
      return sendJson(res, 200, { boxNumber, state: getPublicState() });
    }

    // Host: Gift Exchange (+1) endpoints
    if (req.method === 'POST' && pathname === '/api/host/gift/config') {
      const body = await parseJsonBody(req);
      const total = body.useOnlineCount
        ? Math.max(2, state.players.size)
        : Number(body.totalGifts);
      if (!Number.isFinite(total) || total < 2 || total > 200) {
        return sendJson(res, 400, { error: 'กรุณาใส่จำนวนของขวัญระหว่าง 2–200 ชิ้น' });
      }
      resetGiftPool(total);
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    if (req.method === 'POST' && pathname === '/api/host/gift/draw') {
      if (state.gift.revealAt && Date.now() < state.gift.revealAt) {
        return sendJson(res, 400, { error: 'กำลังจับฉลากอยู่ รอสักครู่นะ!' });
      }
      const allPlayers = Array.from(state.players.values());
      if (allPlayers.length === 0) {
        return sendJson(res, 400, { error: 'ยังไม่มีผู้เล่นในห้องเลย! ให้เพื่อนสแกน QR เข้ามาก่อนนะ' });
      }
      const usedSet = new Set(state.gift.usedPlayerIds);
      const eligiblePlayers = allPlayers.filter((p) => !usedSet.has(p.id));
      if (eligiblePlayers.length === 0) {
        return sendJson(res, 400, { error: 'ทุกคนในห้องจับฉลากครบแล้ว! กด "ล้างประวัติ / เริ่มใหม่" ได้เลย' });
      }
      let drawnNumber;
      let targetNumber;
      const registeredAll = Array.from(state.gift.playerBoxes.values()).sort((a, b) => a - b);
      if (registeredAll.length > 0) {
        const drawnSet = new Set(state.gift.history.map((h) => h.drawnNumber));
        const avail = registeredAll.filter((n) => !drawnSet.has(n));
        if (avail.length === 0) {
          return sendJson(res, 400, { error: 'หมายเลขกล่องที่ลงทะเบียนออกครบหมดแล้ว! กด "ล้างประวัติ / เริ่มใหม่" ได้เลย' });
        }
        drawnNumber = avail[Math.floor(Math.random() * avail.length)];
        const idx = registeredAll.indexOf(drawnNumber);
        targetNumber = registeredAll[(idx + 1) % registeredAll.length];
      } else {
        if (state.gift.remaining.length === 0) {
          return sendJson(res, 400, { error: 'หมายเลขของขวัญออกครบหมดแล้ว! กด "ล้างประวัติ / เริ่มใหม่" ได้เลย' });
        }
        const randIdx = Math.floor(Math.random() * state.gift.remaining.length);
        drawnNumber = state.gift.remaining.splice(randIdx, 1)[0];
        targetNumber = (drawnNumber % state.gift.totalGifts) + 1;
      }

      const pickedPlayer = eligiblePlayers[Math.floor(Math.random() * eligiblePlayers.length)];

      const result = {
        playerId: pickedPlayer.id,
        playerName: pickedPlayer.name,
        playerAvatar: pickedPlayer.avatar,
        drawnNumber,
        targetNumber,
        time: new Date().toLocaleTimeString('th-TH', { hour12: false })
      };

      if (state.gift.timerHandle) {
        clearTimeout(state.gift.timerHandle);
        state.gift.timerHandle = null;
      }
      const drawDurationMs = state.gift.drawDurationSec * 1000;
      state.gift.drawId = Date.now();
      state.gift.revealAt = Date.now() + drawDurationMs;
      state.gift.currentResult = result;
      state.gift.usedPlayerIds.push(pickedPlayer.id);
      state.gift.history.push(result);
      state.gift.timerHandle = setTimeout(() => {
        state.gift.timerHandle = null;
        broadcastState();
      }, drawDurationMs + 50);
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    if (req.method === 'POST' && pathname === '/api/host/gift/reset') {
      resetGiftPool(state.gift.totalGifts);
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Host: Reset entire room (clear players, scores, and all game states)
    if (req.method === 'POST' && pathname === '/api/host/reset-scores') {
      resetGiftPool(state.gift.totalGifts, true);
      state.mode = 'lobby';
      state.selectedGame = 'bingo';
      state.players.clear();
      stopBingoAuto();
      stopQuizAutoTimer();
      state.bingo.drawnWords = [];
      state.bingo.currentWord = null;
      state.bingo.winners = [];
      state.quiz.phase = 'idle';
      state.quiz.currentIndex = -1;
      state.quiz.answers.clear();
      state.vote.phase = 'idle';
      state.vote.currentIndex = -1;
      state.vote.votes.clear();
      if (state.bomb.timerHandle) {
        clearTimeout(state.bomb.timerHandle);
        state.bomb.timerHandle = null;
      }
      state.bomb.phase = 'idle';
      state.bomb.holderId = null;
      state.bomb.passLog = [];
      state.bomb.victim = null;
      state.race.phase = 'idle';
      state.race.progress.clear();
      state.race.finishOrder = [];
      state.race.feed = [];
      if (state.lucky.timerHandle) {
        clearTimeout(state.lucky.timerHandle);
        state.lucky.timerHandle = null;
      }
      state.lucky.currentWinner = null;
      state.lucky.winners = [];
      state.lucky.drawId = null;
      state.lucky.prize = null;
      state.lucky.revealAt = 0;
      broadcastState();
      return sendJson(res, 200, { state: getPublicState() });
    }

    // Static assets
    return serveStatic(pathname, res);
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: 'Internal server error' });
  }
});

// Keep SSE connections alive on mobile networks
setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': ping\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 25000);

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLanIp();
  console.log(`\n🎉 I24 Party Games Server is running!`);
  console.log(`🖥️  Host Screen (Big Screen): http://localhost:${PORT}/?role=host`);
  console.log(`📱 Mobile Join (Same Wi-Fi): http://${lanIp}:${PORT}/?role=player\n`);
});
