(() => {
  const STORAGE_PLAYER_ID = 'it_party_player_id';
  let role = new URLSearchParams(window.location.search).get('role'); // 'host' | 'player' | null
  let serverState = null;
  let playerState = null;
  let selectedAvatar = '🎅';
  let prevWinnerCount = 0;
  let hostStep = 'select'; // 'select' | 'qr' | 'play'
  let selectedGameMode = 'bingo';

  const GAME_LABELS = {
    bingo: '🎱 i24 Bingo',
    quiz: '⚡ มือไวทายถูก',
    vote: '⚖️ เสียงข้างมาก',
    bomb: '💣 ระเบิด Prod Bug',
    race: '🏁 วิ่งแข่งสัตว์',
    lucky: '🎁 Lucky Draw',
    gift: '🎀 จับฉลาก +1'
  };

  const $ = (id) => document.getElementById(id);

  // Confetti burst
  function launchConfetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = $('confetti-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#fbbf24', '#22d3ee', '#f43f5e', '#34d399', '#a78bfa'];
    const particles = Array.from({ length: 90 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 120,
      vx: (Math.random() - 0.5) * 6,
      vy: 3 + Math.random() * 5,
      size: 6 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2
    }));

    let frames = 0;
    function tick() {
      frames += 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      }
      if (frames < 150) {
        requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    requestAnimationFrame(tick);
  }

  async function apiPost(url, body = {}) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  async function refreshPlayerPrivateState() {
    const playerId = localStorage.getItem(STORAGE_PLAYER_ID);
    if (!playerId) return;
    try {
      const res = await fetch(`/api/state?playerId=${encodeURIComponent(playerId)}`);
      const data = await res.json();
      if (data.player) {
        playerState = data.player;
      } else {
        localStorage.removeItem(STORAGE_PLAYER_ID);
        playerState = null;
      }
    } catch {
      // Ignore transient network hiccup
    }
  }

  function setRole(newRole) {
    role = newRole;
    const url = new URL(window.location.href);
    url.searchParams.set('role', newRole);
    window.history.replaceState({}, '', url);
    render();
    if (newRole === 'host') {
      loadJoinInfo();
    }
  }

  async function loadJoinInfo() {
    try {
      const res = await fetch('/api/info');
      const info = await res.json();
      $('host-join-url').textContent = info.joinUrl;
      $('host-qr-img').src = `/api/qr?text=${encodeURIComponent(info.joinUrl)}`;
    } catch {
      $('host-join-url').textContent = `${window.location.origin}/?role=player`;
    }
  }

  let activeLuckyDrawId = null;
  let lastLuckyConfettiId = null;
  let lastGiftConfettiId = null;
  let luckyTumblerCleanup = null;

  function stopLuckyTumbler() {
    if (luckyTumblerCleanup) {
      luckyTumblerCleanup();
      luckyTumblerCleanup = null;
    }
    window.__luckySpinning = false;
  }

  function ensureLuckyTumbler(lucky) {
    if (!lucky || !lucky.isDrawing || !lucky.drawId) return;
    if (activeLuckyDrawId === lucky.drawId && window.__luckySpinning) return;

    stopLuckyTumbler();
    activeLuckyDrawId = lucky.drawId;
    window.__luckySpinning = true;

    const prizeText = lucky.prize || '🎁 ของรางวัลพิเศษ';
    const revealAt = lucky.revealAt || Date.now() + 13000;

    if (role === 'host') {
      const stage = $('host-lucky-stage');
      stage.classList.remove('is-winner');
      stage.classList.add('is-tumbling');
      $('host-lucky-avatar').textContent = '🎁';
      $('host-lucky-name').textContent = 'กำลังลุ้นผู้โชคดี... ✨';
      $('host-lucky-draw-btn').disabled = true;
    } else if (role === 'player') {
      $('player-lucky').classList.remove('is-me-winner');
      $('p-lucky-icon').textContent = '🎁';
      $('p-lucky-title').textContent = `กำลังสุ่ม: ${prizeText}`;
    }

    const tumbler = document.createElement('div');
    tumbler.className = 'lucky-fullscreen-tumbler';
    document.body.appendChild(tumbler);

    const boxW = window.innerWidth;
    const boxH = window.innerHeight;
    const size = 48;
    const radius = size / 2;

    const items = Array.from({ length: 20 }, (_, i) => {
      const el = document.createElement('span');
      el.className = 'lucky-tumbler-item';
      el.textContent = '🎁';
      tumbler.appendChild(el);
      return {
        el,
        x: radius + ((i % 5) * Math.max(100, boxW - size)) / 4,
        y: radius + (Math.floor(i / 5) * Math.max(100, boxH - size)) / 3,
        vx: (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 5),
        vy: (Math.random() > 0.5 ? 1 : -1) * (4.5 + Math.random() * 4.5),
        angle: Math.random() * 360,
        vrot: (Math.random() - 0.5) * 14
      };
    });

    let animId = null;
    function stepPhysics() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (let i = 0; i < items.length; i += 1) {
        const a = items[i];
        a.x += a.vx;
        a.y += a.vy;
        a.angle += a.vrot;

        if (a.x < radius) { a.x = radius; a.vx = Math.abs(a.vx); }
        if (a.x > w - radius) { a.x = w - radius; a.vx = -Math.abs(a.vx); }
        if (a.y < radius) { a.y = radius; a.vy = Math.abs(a.vy); }
        if (a.y > h - radius) { a.y = h - radius; a.vy = -Math.abs(a.vy); }

        for (let j = i + 1; j < items.length; j += 1) {
          const b = items[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0 && dist < size) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (size - dist) * 0.5;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
            const dvx = a.vx - b.vx;
            const dvy = a.vy - b.vy;
            const dot = dvx * nx + dvy * ny;
            if (dot > 0) {
              a.vx -= dot * nx;
              a.vy -= dot * ny;
              b.vx += dot * nx;
              b.vy += dot * ny;
            }
          }
        }
        a.el.style.transform = `translate(${a.x - radius}px, ${a.y - radius}px) rotate(${a.angle}deg)`;
      }
      if (window.__luckySpinning) {
        animId = requestAnimationFrame(stepPhysics);
      }
    }
    animId = requestAnimationFrame(stepPhysics);

    const updateCountdown = () => {
      const remSec = Math.max(0, Math.ceil((revealAt - Date.now()) / 1000));
      if (role === 'host') {
        $('host-lucky-prize-label').textContent = `🎰 กำลังสุ่มรางวัล: ${prizeText} (เหลือ ${remSec}s!)`;
      } else if (role === 'player') {
        $('p-lucky-desc').textContent = `ลุ้นพร้อมกัน... เหลือ ${remSec} วินาที! ✨`;
      }
      return remSec;
    };
    updateCountdown();

    const spinTimer = setInterval(() => {
      if (Date.now() >= revealAt) {
        stopLuckyTumbler();
        render();
      } else {
        updateCountdown();
      }
    }, 100);

    luckyTumblerCleanup = () => {
      clearInterval(spinTimer);
      if (animId) cancelAnimationFrame(animId);
      tumbler.remove();
      if (role === 'host') {
        $('host-lucky-stage').classList.remove('is-tumbling');
        $('host-lucky-draw-btn').disabled = false;
      }
    };
  }

  function renderHost() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.hostStep === hostStep);
    });

    const mode = serverState ? serverState.mode : 'lobby';
    if (serverState) {
      if (mode !== 'lobby') {
        hostStep = 'play';
      } else if (hostStep === 'play') {
        hostStep = 'select';
      }
      document.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.hostStep === hostStep);
      });
    }

    $('host-select').hidden = hostStep !== 'select';
    $('host-lobby').hidden = hostStep !== 'qr';
    $('host-bingo').hidden = hostStep !== 'play' || mode !== 'bingo';
    $('host-quiz').hidden = hostStep !== 'play' || mode !== 'quiz';
    $('host-vote').hidden = hostStep !== 'play' || mode !== 'vote';
    $('host-bomb').hidden = hostStep !== 'play' || mode !== 'bomb';
    $('host-race').hidden = hostStep !== 'play' || mode !== 'race';
    $('host-lucky').hidden = hostStep !== 'play' || mode !== 'lucky';
    $('host-gift').hidden = hostStep !== 'play' || mode !== 'gift';

    const selectedLabel = GAME_LABELS[selectedGameMode] || 'เกมปาร์ตี้';
    $('host-selected-game-badge').textContent = selectedLabel;
    $('host-launch-selected-btn').textContent = `🚀 เริ่มเกม ${selectedLabel} เลย!`;

    if (!serverState) return;
    $('host-player-count').textContent = String(serverState.players.length);

    // Lobby players
    const playersUl = $('host-players-list');
    playersUl.innerHTML = '';
    if (serverState.players.length === 0) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'ยังไม่มีใครเข้าห้องเลย... สแกน QR Code ด้านซ้ายเพื่อเข้าเล่น!';
      playersUl.appendChild(li);
    } else {
      serverState.players.forEach((p, idx) => {
        const li = document.createElement('li');
        li.className = 'player-chip';
        li.style.animationDelay = `${Math.min(idx * 45, 360)}ms`;

        const avatarSpan = document.createElement('span');
        avatarSpan.className = 'player-chip-avatar';
        avatarSpan.textContent = p.avatar;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-chip-name';
        const regBox = serverState.selectedGame === 'gift' && serverState.gift && Array.isArray(serverState.gift.registeredBoxes)
          ? serverState.gift.registeredBoxes.find((b) => b.playerId === p.id)
          : null;
        nameSpan.textContent = regBox ? `${p.name} (#${regBox.boxNumber})` : p.name;

        li.append(avatarSpan, nameSpan);
        playersUl.appendChild(li);
      });
    }

    // Bingo host
    const bingo = serverState.bingo;
    $('bingo-drawn-count').textContent = String(bingo.drawnWords.length);
    $('bingo-total-count').textContent = String(bingo.totalWords);
    $('host-bingo-current').textContent = bingo.currentWord || 'กดปุ่ม "สุ่มคำถัดไป" เพื่อเริ่ม!';

    const histUl = $('host-bingo-history');
    histUl.innerHTML = '';
    for (const word of [...bingo.drawnWords].reverse()) {
      const li = document.createElement('li');
      li.className = 'history-chip';
      li.textContent = word;
      histUl.appendChild(li);
    }

    const winnersBox = $('host-bingo-winners');
    const bingoMaxWinners = bingo.maxWinners || 3;
    const bingoFull = bingo.winners.length >= bingoMaxWinners;
    $('host-bingo-draw-btn').disabled = bingoFull;
    const bingoAutoBtn = $('host-bingo-auto-btn');
    const bingoIntervalSel = $('host-bingo-interval');
    if (bingoIntervalSel && bingo.autoIntervalSec) {
      bingoIntervalSel.value = String(bingo.autoIntervalSec);
    }
    if (bingoAutoBtn) {
      bingoAutoBtn.disabled = bingoFull && !bingo.autoDraw;
      bingoAutoBtn.textContent = bingo.autoDraw ? '⏸️ หยุดสุ่มอัตโนมัติ' : '⏱️ สุ่มอัตโนมัติ';
    }
    if (bingo.winners.length > 0) {
      winnersBox.hidden = false;
      const listText = bingo.winners.map((w, idx) => `#${idx + 1} ${w.avatar} ${w.name} (${w.time})`).join(' • ');
      winnersBox.textContent = `🎉 ผู้ชนะ BINGO (${bingo.winners.length}/${bingoMaxWinners}): ${listText}${bingoFull ? ' — ครบ 3 คนแล้ว!' : ''}`;
      if (bingo.winners.length > prevWinnerCount) {
        launchConfetti();
      }
    } else {
      winnersBox.hidden = true;
    }
    prevWinnerCount = bingo.winners.length;

    // Quiz host
    const quiz = serverState.quiz;
    const quizAutoBtn = $('host-quiz-auto-btn');
    if (quizAutoBtn) {
      quizAutoBtn.textContent = quiz.autoMode ? '🔁 Auto: เปิด' : '⏸️ Auto: ปิด';
    }
    const q = quiz.currentQuestion;
    $('host-quiz-progress').textContent = `ข้อ ${Math.max(0, quiz.currentIndex + 1)} / ${quiz.totalQuestions}`;
    $('host-quiz-answered').textContent = `ตอบแล้ว: ${quiz.answeredCount} / ${serverState.players.length} คน`;

    const choicesDiv = $('host-quiz-choices');
    const explainDiv = $('host-quiz-explanation');
    const revealBtn = $('host-quiz-reveal-btn');
    const nextBtn = $('host-quiz-next-btn');

    if (quiz.phase === 'idle') {
      $('host-quiz-category').textContent = 'เตรียมพร้อม';
      $('host-quiz-prompt').textContent = 'กด "เริ่มข้อแรก / ข้อถัดไป" เพื่อเปิดคำถามบนจอมือถือทุกคน!';
      choicesDiv.innerHTML = '';
      explainDiv.hidden = true;
      revealBtn.hidden = true;
      nextBtn.hidden = false;
      nextBtn.textContent = '▶️ เริ่มข้อแรก';
    } else if (quiz.phase === 'finished') {
      $('host-quiz-category').textContent = 'จบเกมแล้ว! 🎊';
      $('host-quiz-prompt').textContent = 'ครบทุกข้อแล้ว! มาดูผู้ชนะบน Leaderboard ด้านขวากันเลย';
      choicesDiv.innerHTML = '';
      explainDiv.hidden = true;
      revealBtn.hidden = true;
      nextBtn.hidden = true;
      launchConfetti();
    } else if (q) {
      $('host-quiz-category').textContent = q.category;
      $('host-quiz-prompt').textContent = q.prompt;
      choicesDiv.innerHTML = '';
      const CHOICE_SHAPES = ['▲', '◆', '●', '■'];
      q.choices.forEach((choiceText, idx) => {
        const card = document.createElement('div');
        card.className = `host-choice choice-${idx}`;
        if (quiz.phase === 'reveal' && idx === q.correctIndex) {
          card.classList.add('is-correct');
        }
        const label = document.createElement('span');
        label.textContent = `${CHOICE_SHAPES[idx]} ${choiceText}`;
        const count = document.createElement('span');
        count.className = 'muted';
        count.textContent = quiz.phase === 'reveal' ? `${quiz.choiceCounts[idx]} คน` : '';
        card.append(label, count);
        choicesDiv.appendChild(card);
      });

      if (quiz.phase === 'reveal') {
        explainDiv.hidden = false;
        explainDiv.textContent = `💡 เฉลย: ${q.explanation}`;
        revealBtn.hidden = true;
        nextBtn.hidden = false;
        nextBtn.textContent = quiz.currentIndex + 1 >= quiz.totalQuestions ? '🏁 ดูสรุปผล' : '⏭️ ข้อถัดไป';
      } else {
        explainDiv.hidden = true;
        revealBtn.hidden = false;
        nextBtn.hidden = true;
      }
    }

    // Leaderboard
    const lb = $('host-leaderboard');
    lb.innerHTML = '';
    const MEDALS = ['🥇', '🥈', '🥉'];
    quiz.leaderboard.slice(0, 10).forEach((p, idx) => {
      const li = document.createElement('li');
      const rank = MEDALS[idx] || `#${idx + 1}`;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = `${rank} ${p.avatar} ${p.name}`;
      const scoreSpan = document.createElement('span');
      scoreSpan.textContent = `${p.score} pts`;
      li.append(nameSpan, scoreSpan);
      lb.appendChild(li);
    });

    // Vote host (Majority Rules)
    const vote = serverState.vote;
    if (vote) {
      $('host-vote-progress').textContent = `ข้อ ${Math.max(0, vote.currentIndex + 1)} / ${vote.totalPrompts}`;
      $('host-vote-count').textContent = `เลือกแล้ว: ${vote.votedCount} / ${serverState.players.length} คน`;
      const vResults = $('host-vote-results');
      const vNextBtn = $('host-vote-next-btn');
      const vRevealBtn = $('host-vote-reveal-btn');

      if (vote.phase === 'idle') {
        $('host-vote-prompt').textContent = 'กด "เริ่มข้อแรก" เพื่อเปิดโหวต A vs B บนมือถือทุกคน!';
        vResults.innerHTML = '';
        vRevealBtn.hidden = true;
        vNextBtn.hidden = false;
      } else if (vote.phase === 'finished') {
        $('host-vote-prompt').textContent = 'ครบทุกข้อแล้ว! มาดูอันดับผู้ชนะกัน 🎉';
        vResults.innerHTML = '';
        vRevealBtn.hidden = true;
        vNextBtn.hidden = true;
      } else if (vote.currentQuestion) {
        const q = vote.currentQuestion;
        $('host-vote-prompt').textContent = q.prompt;
        vResults.innerHTML = '';
        const totalV = Math.max(1, vote.countA + vote.countB);
        const pctA = Math.round((vote.countA / totalV) * 100);
        const pctB = Math.round((vote.countB / totalV) * 100);

        const cardA = document.createElement('div');
        cardA.className = `majority-card side-a ${vote.phase === 'reveal' && vote.countA >= vote.countB && vote.countA > 0 ? 'is-winner' : ''}`;
        cardA.innerHTML = `<span>${q.optionA}</span>` + (vote.phase === 'reveal' ? `<span class="majority-stat">${vote.countA} คน (${pctA}%)</span>` : '');

        const cardB = document.createElement('div');
        cardB.className = `majority-card side-b ${vote.phase === 'reveal' && vote.countB >= vote.countA && vote.countB > 0 ? 'is-winner' : ''}`;
        cardB.innerHTML = `<span>${q.optionB}</span>` + (vote.phase === 'reveal' ? `<span class="majority-stat">${vote.countB} คน (${pctB}%)</span>` : '');

        vResults.append(cardA, cardB);

        if (vote.phase === 'reveal') {
          vRevealBtn.hidden = true;
          vNextBtn.hidden = false;
          vNextBtn.textContent = vote.currentIndex + 1 >= vote.totalPrompts ? '🏁 สรุปผล' : '⏭️ ข้อถัดไป';
        } else {
          vRevealBtn.hidden = false;
          vNextBtn.hidden = true;
        }
      }

      const vLb = $('host-vote-leaderboard');
      vLb.innerHTML = '';
      quiz.leaderboard.slice(0, 10).forEach((p, idx) => {
        const li = document.createElement('li');
        const rank = MEDALS[idx] || `#${idx + 1}`;
        li.textContent = `${rank} ${p.avatar} ${p.name} — ${p.score} pts`;
        vLb.appendChild(li);
      });
    }

    // Bomb host
    const bomb = serverState.bomb;
    if (bomb) {
      const stage = $('host-bomb-stage');
      stage.classList.toggle('is-ticking', bomb.phase === 'ticking');
      stage.classList.toggle('is-exploded', bomb.phase === 'exploded');
      if (bomb.phase === 'idle') {
        $('host-bomb-status').textContent = 'กด "ปล่อยระเบิด Bug!" เพื่อสุ่มโยนให้คนแรก';
      } else if (bomb.phase === 'ticking' && bomb.holder) {
        $('host-bomb-status').textContent = `💣 อยู่ที่: ${bomb.holder.avatar} ${bomb.holder.name}`;
      } else if (bomb.phase === 'exploded' && bomb.victim) {
        $('host-bomb-status').textContent = `💥 บึ้ม!! ${bomb.victim.avatar} ${bomb.victim.name} โดน Prod Bug ระเบิดใส่!`;
        launchConfetti();
      }
      const logUl = $('host-bomb-log');
      logUl.innerHTML = '';
      for (const entry of [...bomb.passLog].reverse()) {
        const li = document.createElement('li');
        li.className = 'history-chip';
        li.textContent = entry;
        logUl.appendChild(li);
      }
    }

    // Race host (Animated Christmas Stadium)
    const race = serverState.race;
    if (race) {
      const arena = $('host-race-arena');
      arena.classList.toggle('is-racing', race.phase === 'racing');
      $('host-race-start-btn').hidden = race.phase !== 'idle';

      const maxPos = race.runners.reduce((m, r) => Math.max(m, r.pos), 0);
      $('host-race-status-badge').textContent =
        race.phase === 'racing'
          ? `🏁 แข่งวิ่ง — เหลืออีก ${Math.max(0, 100 - maxPos)}%`
          : race.phase === 'finished'
            ? '🏆 เข้าเส้นชัยแล้ว!'
            : '🏁 กดปุ่ม "ไป!" เพื่อปล่อยตัว!';

      // Top overview bar
      const overview = $('host-race-overview');
      overview.innerHTML = '<span class="race-overview-flag" aria-hidden="true">🏁</span>';
      race.runners.forEach((runner) => {
        const dot = document.createElement('span');
        dot.className = 'race-overview-dot';
        dot.textContent = runner.avatar;
        dot.style.insetInlineStart = `${Math.max(4, Math.min(93, runner.pos))}%`;
        overview.appendChild(dot);
      });

      // Clay track lanes
      const track = $('host-race-track');
      track.innerHTML = '';
      const sortedRunners = [...race.runners].sort((a, b) => b.pos - a.pos);
      sortedRunners.forEach((runner) => {
        const lane = document.createElement('div');
        lane.className = 'race-clay-lane';

        const sprite = document.createElement('div');
        sprite.className = `race-runner-sprite ${runner.isStunned ? 'is-stunned' : ''}`;
        sprite.style.insetInlineStart = `${Math.max(11, Math.min(90, 11 + runner.pos * 0.79))}%`;

        const dust = document.createElement('span');
        dust.className = 'race-dust';
        dust.textContent = '💨';

        const pill = document.createElement('span');
        pill.className = 'race-name-pill';
        const fx = runner.isStunned ? ' 🍌' : runner.isBoosted ? ' ☕' : '';
        pill.textContent = `${runner.name}${fx}`;

        const avatar = document.createElement('span');
        avatar.className = 'race-avatar-badge';
        avatar.textContent = runner.avatar;

        sprite.append(dust, pill, avatar);
        lane.appendChild(sprite);
        track.appendChild(lane);
      });

      const podium = $('host-race-podium');
      if (race.finishOrder.length > 0) {
        podium.hidden = false;
        podium.textContent = `🏆 ผู้เข้าเส้นชัย: ${race.finishOrder.map((f) => `#${f.rank} ${f.avatar} ${f.name} (+${f.points} pts)`).join(' • ')}`;
        if (race.phase === 'finished') launchConfetti();
      } else {
        podium.hidden = true;
      }

      const feedUl = $('host-race-feed');
      feedUl.innerHTML = '';
      for (const item of [...race.feed].reverse()) {
        const li = document.createElement('li');
        li.className = 'history-chip';
        li.textContent = item;
        feedUl.appendChild(li);
      }
    }

    // Lucky Draw host
    const lucky = serverState.lucky;
    if (lucky) {
      const wonIds = new Set(lucky.winners.map((w) => w.id));
      const exclude = $('host-lucky-exclude').checked;
      const eligibleCount = exclude
        ? serverState.players.filter((p) => !wonIds.has(p.id)).length
        : serverState.players.length;
      $('host-lucky-pool-badge').textContent = `ผู้มีสิทธิ์ ${eligibleCount} คน`;

      if (mode === 'lucky' && lucky.isDrawing) {
        ensureLuckyTumbler(lucky);
      } else {
        if (window.__luckySpinning) stopLuckyTumbler();
        const stage = $('host-lucky-stage');
        stage.classList.remove('is-tumbling');
        if (lucky.currentWinner) {
          stage.classList.add('is-winner');
          $('host-lucky-prize-label').textContent = `🎉 ผู้โชคดี: ${lucky.currentWinner.prize}`;
          $('host-lucky-avatar').textContent = lucky.currentWinner.avatar;
          $('host-lucky-name').textContent = lucky.currentWinner.name;
          if (lucky.drawId && lucky.drawId !== lastLuckyConfettiId) {
            lastLuckyConfettiId = lucky.drawId;
            launchConfetti();
          }
        } else {
          stage.classList.remove('is-winner');
          $('host-lucky-prize-label').textContent = 'READY TO DRAW';
          $('host-lucky-avatar').textContent = '🎁';
          $('host-lucky-name').textContent = 'กดปุ่ม "สุ่มผู้โชคดี!" ด้านล่างได้เลย';
        }
      }

      const wUl = $('host-lucky-winners');
      wUl.innerHTML = '';
      [...lucky.winners].reverse().forEach((w) => {
        const li = document.createElement('li');
        li.innerHTML = `<span>${w.avatar} ${w.name}</span><span class="muted">${w.prize}</span>`;
        wUl.appendChild(li);
      });
    }

    // Gift Exchange (+1) host
    const gift = serverState.gift;
    if (gift) {
      $('host-gift-pool-badge').textContent = `เหลือ ${gift.remainingCount} / ${gift.totalGifts} เบอร์`;
      const giftTotalInput = $('host-gift-total');
      if (document.activeElement !== giftTotalInput && gift.totalGifts) {
        giftTotalInput.value = String(gift.totalGifts);
      }
      const stage = $('host-gift-stage');
      const pills = $('host-gift-result-pills');
      const drawBtn = $('host-gift-draw-btn');
      drawBtn.disabled = Boolean(gift.isDrawing || gift.remainingCount === 0);

      if (gift.isDrawing) {
        stage.classList.remove('is-winner');
        stage.classList.add('is-tumbling');
        $('host-gift-avatar').textContent = '🎀';
        $('host-gift-name').textContent = 'กำลังสุ่มผู้จับและหมายเลข... ✨';
        pills.hidden = true;
      } else if (gift.currentResult) {
        const r = gift.currentResult;
        stage.classList.remove('is-tumbling');
        stage.classList.add('is-winner');
        $('host-gift-label').textContent = `🎉 ผลการจับฉลาก (กติกา +1)`;
        $('host-gift-avatar').textContent = r.playerAvatar;
        $('host-gift-name').textContent = r.playerName;
        pills.hidden = false;
        pills.innerHTML = `<span class="mono-tag" style="font-size: 1.15rem; padding: 0.45rem 0.9rem;">จับได้เบอร์ <strong>${r.drawnNumber}</strong></span><span style="font-size: 1.3rem;">➔</span><span class="badge-lime" style="font-size: 1.25rem; padding: 0.45rem 1rem;">รับของขวัญเบอร์ <strong>${r.targetNumber}</strong></span>`;
        if (gift.drawId && gift.drawId !== lastGiftConfettiId) {
          lastGiftConfettiId = gift.drawId;
          launchConfetti();
        }
      } else {
        stage.classList.remove('is-tumbling', 'is-winner');
        $('host-gift-label').textContent = 'กติกา: จับได้เลข X → รับของขวัญเบอร์ X+1';
        $('host-gift-avatar').textContent = '🎀';
        $('host-gift-name').textContent = 'กดปุ่ม "สุ่มจับฉลากเลย!" เพื่อเริ่มจับ';
        pills.hidden = true;
      }

      const regBadge = $('host-gift-reg-badge');
      const regUl = $('host-gift-registered');
      const regList = gift.registeredBoxes || [];
      if (regBadge) regBadge.textContent = `${regList.length} / ${serverState.players.length}`;
      if (regUl) {
        regUl.innerHTML = '';
        if (regList.length === 0) {
          const li = document.createElement('li');
          li.className = 'muted';
          li.textContent = 'ยังไม่มีผู้เล่นใส่เลขกล่อง — ให้ทุกคนพิมพ์เลขสติ๊กเกอร์บนมือถือได้เลย';
          regUl.appendChild(li);
        } else {
          regList.forEach((b) => {
            const li = document.createElement('li');
            li.textContent = `${b.playerAvatar} ${b.playerName}: เบอร์ ${b.boxNumber}`;
            regUl.appendChild(li);
          });
        }
      }

      const gUl = $('host-gift-history');
      gUl.innerHTML = '';
      [...gift.history].reverse().forEach((item, idx) => {
        const num = gift.history.length - idx;
        const li = document.createElement('li');
        li.innerHTML = `<span>#${num} ${item.playerAvatar} ${item.playerName}</span><span class="muted">ได้ ${item.drawnNumber} → รับ <strong>${item.targetNumber}</strong></span>`;
        gUl.appendChild(li);
      });
    }
  }

  const LOBBY_WAITING_INFO = {
    bingo: {
      title: 'กำลังรอเริ่ม 🎱 i24 Bingo... ⏳',
      desc: 'เตรียมตัวให้พร้อม! เดี๋ยว Host จะสุ่มคำศัพท์ 4×4 ให้คุณแตะติ๊กบนมือถือ'
    },
    quiz: {
      title: 'กำลังรอเริ่ม ⚡ มือไวทายถูก... ⏳',
      desc: 'เตรียมนิ้วให้พร้อม! อ่านโจทย์บนจอใหญ่แล้วกดตอบให้ไวที่สุด!'
    },
    vote: {
      title: 'กำลังรอเริ่ม ⚖️ เสียงข้างมาก... ⏳',
      desc: 'เตรียมทายใจเพื่อนทั้งห้อง! เลือกฝั่ง A หรือ B ให้ตรงกับเสียงส่วนใหญ่!'
    },
    bomb: {
      title: 'กำลังรอเริ่ม 💣 ระเบิด Prod Bug... ⏳',
      desc: 'ระวังให้ดี! ถ้าได้ระเบิดมาเมื่อไหร่ รีบโยนต่อให้เพื่อนก่อนมันบึ้ม!'
    },
    race: {
      title: 'กำลังรอเริ่ม 🏁 วิ่งแข่งสัตว์... ⏳',
      desc: 'วอร์มนิ้วรอเลย! กดรัวเพื่อวิ่ง โด๊ปกาแฟ และกดกันซีนเพื่อนเข้าเส้นชัย!'
    },
    lucky: {
      title: 'กำลังรอสุ่ม 🎁 Lucky Draw... ⏳',
      desc: 'เตรียมลุ้นชื่อของคุณบนหน้าจอใหญ่ได้เลย! ✨'
    },
    gift: {
      title: 'กำลังรอเริ่ม 🎀 จับฉลาก +1... ⏳',
      desc: 'กติกา: จับได้เลขไหน รับของขวัญเบอร์ +1 ไปเลย! (เลขสุดท้ายวนกลับเบอร์ 1)'
    }
  };

  function renderPlayer() {
    if (!playerState) {
      $('player-join-card').hidden = false;
      $('player-active').hidden = true;
      return;
    }

    $('player-join-card').hidden = true;
    $('player-active').hidden = false;
    $('p-avatar').textContent = playerState.avatar;
    $('p-name').textContent = playerState.name;
    $('p-score').textContent = String(playerState.score);

    const mode = serverState ? serverState.mode : 'lobby';
    const modeLabels = {
      lobby: 'Lobby',
      bingo: 'i24 Bingo',
      quiz: 'มือไวทายถูก',
      vote: 'เสียงข้างมาก',
      bomb: 'ระเบิดเวลา',
      race: 'วิ่งแข่งสัตว์',
      lucky: 'Lucky Draw',
      gift: 'จับฉลาก +1'
    };
    $('p-mode-badge').textContent = modeLabels[mode] || mode;

    $('player-lobby').hidden = mode !== 'lobby';
    if (mode === 'lobby' && serverState) {
      const info = LOBBY_WAITING_INFO[serverState.selectedGame] || LOBBY_WAITING_INFO.bingo;
      $('p-lobby-title').textContent = info.title;
      $('p-lobby-desc').textContent = info.desc;
      const lobbyGiftForm = $('p-lobby-gift-form');
      if (lobbyGiftForm) {
        const showGiftForm = serverState.selectedGame === 'gift';
        lobbyGiftForm.hidden = !showGiftForm;
        if (showGiftForm && serverState.gift) {
          const myBox = (serverState.gift.registeredBoxes || []).find((b) => b.playerId === playerState.id);
          const locked = Boolean(serverState.gift.isDrawing || serverState.gift.history.length > 0);
          const lobbyGiftInput = $('p-lobby-gift-input');
          const lobbyGiftBtn = $('p-lobby-gift-btn');
          lobbyGiftInput.disabled = locked;
          lobbyGiftBtn.disabled = locked;
          if (myBox && document.activeElement !== lobbyGiftInput) {
            lobbyGiftInput.value = String(myBox.boxNumber);
          }
          lobbyGiftBtn.textContent = myBox ? 'อัปเดตเลข' : 'ยืนยันเลข';
          if (myBox && !$('p-lobby-gift-feedback').textContent) {
            $('p-lobby-gift-feedback').textContent = `✅ กล่องของคุณคือเบอร์ ${myBox.boxNumber}`;
          }
        }
      }
    }
    $('player-bingo').hidden = mode !== 'bingo';
    $('player-quiz').hidden = mode !== 'quiz';
    $('player-vote').hidden = mode !== 'vote';
    $('player-bomb').hidden = mode !== 'bomb';
    $('player-race').hidden = mode !== 'race';
    $('player-lucky').hidden = mode !== 'lucky';
    $('player-gift').hidden = mode !== 'gift';
    $('view-player').classList.toggle('is-wide-race', mode === 'race');

    // Player Bingo
    if (mode === 'bingo' && serverState) {
      $('p-bingo-current').textContent = serverState.bingo.currentWord || 'รอ Host สุ่มคำ...';
      const grid = $('p-bingo-grid');
      grid.innerHTML = '';
      const markedSet = new Set(playerState.marked);

      playerState.card.forEach((word, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bingo-cell';
        if (markedSet.has(idx)) btn.classList.add('is-marked');
        btn.textContent = word;
        btn.setAttribute('aria-pressed', String(markedSet.has(idx)));
        btn.addEventListener('click', async () => {
          try {
            const res = await apiPost('/api/player/bingo/toggle', {
              playerId: playerState.id,
              index: idx
            });
            playerState = res.player;
            $('p-bingo-feedback').textContent = '';
            renderPlayer();
          } catch (err) {
            $('p-bingo-feedback').textContent = err.message;
          }
        });
        grid.appendChild(btn);
      });

      // Draw cute snowy trail line across completed 4-in-a-row lines
      const svg = $('p-bingo-lines-svg');
      svg.innerHTML = '';
      const winningLines = playerState.winningLines || [];
      winningLines.forEach((line) => {
        const start = line[0];
        const end = line[line.length - 1];
        const x1 = (start % 4) * 100 + 50;
        const y1 = Math.floor(start / 4) * 100 + 50;
        const x2 = (end % 4) * 100 + 50;
        const y2 = Math.floor(end / 4) * 100 + 50;

        const glowEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        glowEl.setAttribute('x1', String(x1));
        glowEl.setAttribute('y1', String(y1));
        glowEl.setAttribute('x2', String(x2));
        glowEl.setAttribute('y2', String(y2));
        glowEl.setAttribute('stroke', '#EF4444');
        glowEl.setAttribute('stroke-width', '4.5');
        glowEl.setAttribute('stroke-opacity', '0.88');
        glowEl.setAttribute('stroke-linecap', 'round');

        const snowEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        snowEl.setAttribute('x1', String(x1));
        snowEl.setAttribute('y1', String(y1));
        snowEl.setAttribute('x2', String(x2));
        snowEl.setAttribute('y2', String(y2));
        snowEl.setAttribute('stroke', '#FFFFFF');
        snowEl.setAttribute('stroke-width', '2.5');
        snowEl.setAttribute('stroke-dasharray', '1 9');
        snowEl.setAttribute('stroke-linecap', 'round');

        svg.append(glowEl, snowEl);
      });

      const claimBtn = $('p-bingo-claim-btn');
      const maxWinners = (serverState && serverState.bingo && serverState.bingo.maxWinners) || 3;
      const bingoFull = Boolean(serverState && serverState.bingo && serverState.bingo.winners.length >= maxWinners);
      claimBtn.disabled = !playerState.hasBingoLine || playerState.bingoWon || bingoFull;
      if (playerState.bingoWon) {
        claimBtn.textContent = '🏆 คุณ BINGO แล้ว!';
      } else if (bingoFull) {
        claimBtn.textContent = `ครบผู้ชนะ BINGO ${maxWinners} คนแล้ว 🎉`;
      } else {
        claimBtn.textContent = '🎉 ครบ 4 ช่องเรียงกันแล้ว กด BINGO!';
      }
    }

    // Player Quiz
    if (mode === 'quiz' && serverState) {
      const quiz = serverState.quiz;
      const q = quiz.currentQuestion;
      const choicesWrap = $('p-quiz-choices');
      const resultEl = $('p-quiz-result');
      choicesWrap.innerHTML = '';

      if (quiz.phase === 'idle' || !q) {
        $('p-quiz-category').textContent = 'เตรียมพร้อม';
        $('p-quiz-prompt').textContent = 'รอ Host กดเริ่มคำถาม... 👀';
        resultEl.textContent = '';
      } else if (quiz.phase === 'finished') {
        $('p-quiz-category').textContent = 'จบเกมแล้ว!';
        $('p-quiz-prompt').textContent = `คะแนนรวมของคุณ: ${playerState.score} คะแนน 🎉`;
        resultEl.textContent = 'ดูอันดับผู้ชนะบนหน้าจอใหญ่ได้เลย!';
      } else {
        $('p-quiz-category').textContent = q.category;
        $('p-quiz-prompt').textContent = q.prompt;
        const myAns = playerState.myAnswer;

        const CHOICE_SHAPES = ['▲', '◆', '●', '■'];
        q.choices.forEach((choiceText, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `p-choice-btn choice-${idx}`;
          btn.textContent = `${CHOICE_SHAPES[idx]} ${choiceText}`;

          if (myAns && myAns.choiceIndex === idx) {
            btn.classList.add('is-picked');
          }
          if (quiz.phase === 'reveal' || myAns) {
            btn.disabled = true;
          }

          btn.addEventListener('click', async () => {
            try {
              const res = await apiPost('/api/player/quiz/answer', {
                playerId: playerState.id,
                choiceIndex: idx
              });
              playerState = res.player;
              renderPlayer();
            } catch (err) {
              resultEl.textContent = err.message;
            }
          });
          choicesWrap.appendChild(btn);
        });

        if (quiz.phase === 'reveal') {
          resultEl.textContent = '👀 ดูเฉลยและผลคะแนนบนหน้าจอใหญ่ได้เลย!';
        } else if (myAns) {
          resultEl.textContent = 'ส่งคำตอบแล้ว! รอเพื่อนๆ และดูเฉลยบนจอใหญ่...';
        } else {
          resultEl.textContent = 'รีบจิ้มคำตอบที่ถูกเลย ยิ่งเร็วยิ่งได้คะแนนเยอะ!';
        }
      }
    }

    // Player Vote (Majority Rules A vs B)
    if (mode === 'vote' && serverState) {
      const vote = serverState.vote;
      const targetsDiv = $('p-vote-targets');
      const fb = $('p-vote-feedback');
      targetsDiv.innerHTML = '';

      if (vote.phase === 'idle') {
        $('p-vote-prompt').textContent = 'รอ Host เปิดหัวข้อ... 👀';
        fb.textContent = '';
      } else if (vote.phase === 'finished') {
        $('p-vote-prompt').textContent = 'จบเกมเสียงข้างมากแล้ว! 🎉';
        fb.textContent = '';
      } else if (vote.currentQuestion) {
        const q = vote.currentQuestion;
        $('p-vote-prompt').textContent = q.prompt;

        [
          { key: 'A', label: q.optionA, cls: 'choice-1' },
          { key: 'B', label: q.optionB, cls: 'choice-0' }
        ].forEach((opt) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `p-choice-btn ${opt.cls} ${playerState.myVote === opt.key ? 'is-picked' : ''}`;
          btn.textContent = opt.label;
          btn.disabled = vote.phase !== 'voting';
          btn.addEventListener('click', async () => {
            try {
              const res = await apiPost('/api/player/vote/cast', {
                playerId: playerState.id,
                choice: opt.key
              });
              playerState = res.player;
              fb.textContent = `เลือกฝั่ง "${opt.label}" แล้ว! รอลุ้นผลบนจอใหญ่!`;
              renderPlayer();
            } catch (err) {
              fb.textContent = err.message;
            }
          });
          targetsDiv.appendChild(btn);
        });

        if (vote.phase === 'reveal') {
          const cA = vote.countA;
          const cB = vote.countB;
          const won =
            playerState.myVote &&
            ((cA > cB && playerState.myVote === 'A') ||
              (cB > cA && playerState.myVote === 'B') ||
              (cA === cB && (cA > 0 || cB > 0)));
          fb.textContent = won ? '🎉 อยู่ฝั่งเสียงข้างมาก! +250 คะแนน' : '😅 รอบนี้เป็นเสียงส่วนน้อยจ้า!';
        }
      }
    }

    // Player Bomb
    if (mode === 'bomb' && serverState) {
      const bomb = serverState.bomb;
      const banner = $('p-bomb-banner');
      const targetsDiv = $('p-bomb-targets');
      const fb = $('p-bomb-feedback');
      const isHolder = bomb.phase === 'ticking' && bomb.holder && bomb.holder.id === playerState.id;

      banner.classList.toggle('is-holder', Boolean(isHolder));
      targetsDiv.innerHTML = '';
      fb.textContent = '';

      if (bomb.phase === 'idle') {
        $('p-bomb-status').textContent = 'รอ Host กดปล่อยระเบิด Prod Bug... 💣';
      } else if (bomb.phase === 'exploded') {
        const isVictim = bomb.victim && bomb.victim.id === playerState.id;
        $('p-bomb-status').textContent = isVictim
          ? '💥 ตู้ม!! คุณโดน Prod Bug ระเบิดใส่!'
          : `🎉 รอดตาย! ${bomb.victim ? bomb.victim.name : ''} โดนระเบิดแทนแล้ว (+300 pts)`;
      } else if (isHolder) {
        $('p-bomb-status').textContent = '⚠️ ระเบิดอยู่ที่คุณ! รีบจิ้มชื่อเพื่อนเพื่อโยนหนีด่วน!';
        serverState.players
          .filter((p) => p.id !== playerState.id)
          .forEach((p) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'vote-target-btn';
            btn.textContent = `โยนให้ ${p.avatar} ${p.name}`;
            btn.addEventListener('click', async () => {
              try {
                await apiPost('/api/player/bomb/pass', {
                  playerId: playerState.id,
                  targetId: p.id
                });
              } catch (err) {
                fb.textContent = err.message;
              }
            });
            targetsDiv.appendChild(btn);
          });
      } else {
        $('p-bomb-status').textContent = `ตอนนี้ระเบิดอยู่ที่ ${bomb.holder ? `${bomb.holder.avatar} ${bomb.holder.name}` : '...'} — ระวังโดนโยนมา!`;
      }
    }

    // Player Animal Race
    if (mode === 'race' && serverState) {
      const race = serverState.race;
      const myRace = playerState.myRace || { pos: 0, taps: 0, boostReady: false, boostActive: false, stunActive: false, saboReady: false, saboCooldownSec: 0 };
      const isRacing = race.phase === 'racing' && myRace.pos < 100;

      $('p-race-pos').textContent = `${myRace.pos}%`;
      $('p-race-arena').classList.toggle('is-racing', isRacing);

      // Mobile overview bar (all players)
      const pOverview = $('p-race-overview');
      pOverview.innerHTML = '<span class="race-overview-flag" aria-hidden="true">🏁</span>';
      race.runners.forEach((runner) => {
        const dot = document.createElement('span');
        dot.className = 'race-overview-dot';
        dot.textContent = runner.avatar;
        dot.style.insetInlineStart = `${Math.max(4, Math.min(93, runner.pos))}%`;
        pOverview.appendChild(dot);
      });

      // Mobile clay track (Top 6 leaders + self so 40 players stay clean & smooth!)
      const pTrack = $('p-race-track');
      pTrack.innerHTML = '';
      const sortedMobileRunners = [...race.runners].sort((a, b) => b.pos - a.pos);
      const topRunners = sortedMobileRunners.slice(0, 6);
      if (!topRunners.some((r) => r.id === playerState.id)) {
        const me = sortedMobileRunners.find((r) => r.id === playerState.id);
        if (me) topRunners.push(me);
      }
      topRunners.forEach((runner) => {
        const lane = document.createElement('div');
        lane.className = 'race-clay-lane';
        const sprite = document.createElement('div');
        sprite.className = `race-runner-sprite ${runner.isStunned ? 'is-stunned' : ''}`;
        sprite.style.insetInlineStart = `${Math.max(15, Math.min(82, 15 + runner.pos * 0.67))}%`;

        const dust = document.createElement('span');
        dust.className = 'race-dust';
        dust.textContent = '💨';

        const pill = document.createElement('span');
        pill.className = `race-name-pill ${runner.id === playerState.id ? 'is-me' : ''}`;
        const fx = runner.isStunned ? ' 🍌' : runner.isBoosted ? ' ☕' : '';
        pill.textContent = `${runner.id === playerState.id ? '★ ' : ''}${runner.name}${fx}`;

        const avatar = document.createElement('span');
        avatar.className = 'race-avatar-badge';
        avatar.textContent = runner.avatar;

        sprite.append(dust, pill, avatar);
        lane.appendChild(sprite);
        pTrack.appendChild(lane);
      });

      $('p-race-run-btn').disabled = !isRacing;
      $('p-race-boost-btn').disabled = !isRacing || !myRace.boostReady;
      $('p-race-sabo-btn').disabled = !isRacing || !myRace.saboReady;

      $('p-race-boost-btn').textContent = myRace.boostActive
        ? '🔥 กำลังติด Turbo!'
        : `☕ โด๊ปกาแฟ (${Math.min(8, myRace.taps)}/8)`;
      $('p-race-sabo-btn').textContent = myRace.saboReady
        ? '🍌 กันซีนตัวนำ (-8%)'
        : `🍌 รอ ${myRace.saboCooldownSec}s`;

      if (race.phase === 'idle') {
        $('p-race-state-text').textContent = 'เตรียมนิ้วให้พร้อม รอ Host กดปล่อยตัว...';
      } else if (myRace.pos >= 100 || race.phase === 'finished') {
        $('p-race-state-text').textContent = '🏁 จบการแข่งขันแล้ว! ดูอันดับบนจอใหญ่เลย';
      } else if (myRace.stunActive) {
        $('p-race-state-text').textContent = '🍌 โดนเพื่อนกันซีน! รีบกดวิ่งต่อ!';
      } else if (myRace.boostActive) {
        $('p-race-state-text').textContent = '☕ ติด Turbo x2! กดรัวเลย!';
      } else {
        $('p-race-state-text').textContent = 'กดปุ่มวิ่งรัวๆ! ครบ 8 ทีใช้กาแฟ Turbo ได้!';
      }
    }

    // Player Lucky Draw
    if (mode === 'lucky' && serverState && serverState.lucky) {
      const lucky = serverState.lucky;
      const card = $('player-lucky');
      if (lucky.isDrawing) {
        card.classList.remove('is-me-winner');
        ensureLuckyTumbler(lucky);
        return;
      }
      if (window.__luckySpinning) stopLuckyTumbler();
      const isMe = lucky.currentWinner && lucky.currentWinner.id === playerState.id;
      card.classList.toggle('is-me-winner', Boolean(isMe));
      if (isMe) {
        $('p-lucky-icon').textContent = '🎉';
        $('p-lucky-title').textContent = `ยินดีด้วย ${playerState.name}!`;
        $('p-lucky-desc').textContent = `คุณเป็นผู้โชคดีได้รับ ${lucky.currentWinner.prize}!`;
        if (lucky.drawId && lucky.drawId !== lastLuckyConfettiId) {
          lastLuckyConfettiId = lucky.drawId;
          launchConfetti();
        }
      } else if (lucky.currentWinner) {
        $('p-lucky-icon').textContent = '🎁';
        $('p-lucky-title').textContent = `ผู้โชคดี: ${lucky.currentWinner.avatar} ${lucky.currentWinner.name}`;
        $('p-lucky-desc').textContent = `ได้รับ ${lucky.currentWinner.prize} — รอลุ้นรอบต่อไปนะ!`;
      } else {
        $('p-lucky-icon').textContent = '🎁';
        $('p-lucky-title').textContent = 'กำลังลุ้น Lucky Draw!';
        $('p-lucky-desc').textContent = 'จับตาดูหน้าจอใหญ่ให้ดี... อาจเป็นชื่อคุณก็ได้! ✨';
      }
    } else if (window.__luckySpinning) {
      stopLuckyTumbler();
    }

    // Player Gift Exchange (+1)
    if (mode === 'gift' && serverState && serverState.gift) {
      const gift = serverState.gift;
      const card = $('player-gift');
      const regForm = $('p-gift-register-form');
      const regInput = $('p-gift-box-input');
      const regBtn = $('p-gift-register-btn');
      const myBox = (gift.registeredBoxes || []).find((b) => b.playerId === playerState.id);
      const locked = gift.isDrawing || gift.history.length > 0;
      if (regForm) {
        regInput.disabled = locked;
        regBtn.disabled = locked;
        if (myBox && document.activeElement !== regInput) {
          regInput.value = String(myBox.boxNumber);
        }
        regBtn.textContent = myBox ? 'อัปเดตเลข' : 'ยืนยันเลข';
      }
      const myRecord = gift.history.find((h) => h.playerId === playerState.id);
      const mineEl = $('p-gift-mine');
      if (myRecord) {
        mineEl.hidden = false;
        mineEl.textContent = `ของฉัน: จับได้เบอร์ ${myRecord.drawnNumber} → รับของขวัญเบอร์ ${myRecord.targetNumber}`;
      } else {
        mineEl.hidden = true;
      }

      if (gift.isDrawing) {
        card.classList.remove('is-me-winner');
        const rem = Math.max(0, Math.ceil((gift.revealAt - Date.now()) / 1000));
        $('p-gift-icon').textContent = '🎲';
        $('p-gift-title').textContent = 'กำลังสุ่มจับฉลาก...';
        $('p-gift-desc').textContent = `ลุ้นพร้อมกัน! เหลือ ${rem} วินาที ✨`;
      } else if (gift.currentResult && gift.currentResult.playerId === playerState.id) {
        const r = gift.currentResult;
        card.classList.add('is-me-winner');
        $('p-gift-icon').textContent = '🎉';
        $('p-gift-title').textContent = `ถึงตาคุณแล้ว ${playerState.name}!`;
        $('p-gift-desc').textContent = `คุณจับได้เบอร์ ${r.drawnNumber} → ไปรับของขวัญเบอร์ ${r.targetNumber} ได้เลย! 🎁`;
        if (gift.drawId && gift.drawId !== lastGiftConfettiId) {
          lastGiftConfettiId = gift.drawId;
          launchConfetti();
        }
      } else if (gift.currentResult) {
        const r = gift.currentResult;
        card.classList.remove('is-me-winner');
        $('p-gift-icon').textContent = '🎀';
        $('p-gift-title').textContent = `${r.playerAvatar} ${r.playerName} จับได้เบอร์ ${r.drawnNumber}`;
        $('p-gift-desc').textContent = `→ รับของขวัญเบอร์ ${r.targetNumber}!`;
      } else {
        card.classList.remove('is-me-winner');
        $('p-gift-icon').textContent = '🎀';
        $('p-gift-title').textContent = 'กำลังรอจับฉลากของขวัญ (+1)!';
        $('p-gift-desc').textContent = 'จับตาดูหน้าจอใหญ่... จับได้เลขไหน รับเบอร์ +1 เลย!';
      }
    }
  }

  function render() {
    $('view-landing').hidden = Boolean(role);
    $('view-host').hidden = role !== 'host';
    $('view-player').hidden = role !== 'player';
    $('host-topbar-tabs').hidden = role !== 'host';
    $('host-topbar-actions').hidden = role !== 'host';

    if (role === 'host') {
      $('role-subtitle').textContent = 'โหมด Host • ROOM #I24-PARTY';
      renderHost();
    } else if (role === 'player') {
      $('role-subtitle').textContent = 'โหมดผู้เล่น (มือถือ)';
      renderPlayer();
    } else {
      $('role-subtitle').textContent = 'เลือกโหมดการเล่น';
    }
  }

  // Countdown timer ticker
  setInterval(() => {
    if (!serverState) return;
    if (serverState.mode === 'bingo') {
      const bingo = serverState.bingo;
      const bingoAutoBtn = $('host-bingo-auto-btn');
      if (bingoAutoBtn) {
        if (bingo.autoDraw && bingo.nextDrawAt) {
          const rem = Math.max(0, Math.ceil((bingo.nextDrawAt - Date.now()) / 1000));
          bingoAutoBtn.textContent = `⏸️ หยุดสุ่มอัตโนมัติ (${rem}s)`;
        } else {
          bingoAutoBtn.textContent = '⏱️ สุ่มอัตโนมัติ';
        }
      }
    } else if (serverState.mode === 'quiz') {
      const quiz = serverState.quiz;
      let label = '⏱️ --';
      if (quiz.phase === 'question') {
        const elapsed = Math.floor((Date.now() - quiz.questionStartedAt) / 1000);
        const rem = Math.max(0, quiz.durationSec - elapsed);
        label = `⏱️ ${rem}s`;
      } else if (quiz.phase === 'reveal') {
        if (quiz.autoMode && quiz.autoNextAt) {
          const rem = Math.max(0, Math.ceil((quiz.autoNextAt - Date.now()) / 1000));
          label = `👀 เฉลย (ไปต่อ ${rem}s)`;
        } else {
          label = '👀 เฉลย';
        }
      }
      $('host-quiz-timer').textContent = label;
      $('p-quiz-timer').textContent = label;
    } else if (serverState.mode === 'bomb') {
      const bomb = serverState.bomb;
      if (bomb.phase === 'ticking') {
        const rem = Math.max(0, Math.ceil((bomb.explodeAt - Date.now()) / 1000));
        $('host-bomb-timer').textContent = `💣 เหลือ ${rem}s`;
      } else if (bomb.phase === 'exploded') {
        $('host-bomb-timer').textContent = '💥 บึ้มแล้ว!';
      } else {
        $('host-bomb-timer').textContent = '⏱️ พร้อมปล่อย';
      }
    } else if (serverState.mode === 'gift' && serverState.gift && serverState.gift.isDrawing) {
      const rem = Math.max(0, Math.ceil((serverState.gift.revealAt - Date.now()) / 1000));
      if (role === 'host') {
        $('host-gift-label').textContent = `🎲 กำลังสุ่มจับฉลาก... (เหลือ ${rem}s!)`;
      } else if (role === 'player') {
        $('p-gift-desc').textContent = `ลุ้นพร้อมกัน! เหลือ ${rem} วินาที ✨`;
      }
    }
  }, 250);

  // SSE Connection
  function connectEvents() {
    const es = new EventSource('/api/events');
    es.onopen = () => {
      $('connection-text').textContent = 'Live';
    };
    es.onmessage = async (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'state') {
          serverState = msg.state;
          if (role === 'player') {
            await refreshPlayerPrivateState();
          }
          render();
        }
      } catch {
        // Ignore parse error
      }
    };
    es.onerror = () => {
      $('connection-text').textContent = 'Reconnecting...';
    };
  }

  // Event Listeners
  $('choose-host-btn').addEventListener('click', () => setRole('host'));
  $('choose-player-btn').addEventListener('click', () => setRole('player'));

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = btn.dataset.hostStep;
      if (step === 'select' || step === 'qr') {
        hostStep = step;
        if (serverState && serverState.mode !== 'lobby') {
          apiPost('/api/host/mode', { mode: 'lobby' }).catch((err) => alert(err.message));
        } else {
          renderHost();
        }
      } else if (step === 'play') {
        hostStep = 'play';
        apiPost('/api/host/mode', { mode: selectedGameMode }).catch((err) => alert(err.message));
      }
    });
  });

  const selectGameForQr = (gameMode) => {
    selectedGameMode = gameMode;
    hostStep = 'qr';
    renderHost();
    loadJoinInfo();
    apiPost('/api/host/select-game', { game: gameMode }).catch(() => {
      if (serverState && serverState.mode !== 'lobby') {
        apiPost('/api/host/mode', { mode: 'lobby' }).catch(() => {});
      }
    });
  };

  $('start-bingo-from-lobby').addEventListener('click', () => selectGameForQr('bingo'));
  $('start-quiz-from-lobby').addEventListener('click', () => selectGameForQr('quiz'));
  $('start-vote-from-lobby').addEventListener('click', () => selectGameForQr('vote'));
  $('start-bomb-from-lobby').addEventListener('click', () => selectGameForQr('bomb'));
  $('start-race-from-lobby').addEventListener('click', () => selectGameForQr('race'));
  $('start-lucky-from-lobby').addEventListener('click', () => selectGameForQr('lucky'));
  $('start-gift-from-lobby').addEventListener('click', () => selectGameForQr('gift'));

  $('host-gift-config-btn').addEventListener('click', async () => {
    const totalGifts = Number($('host-gift-total').value);
    try {
      await apiPost('/api/host/gift/config', { totalGifts });
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-gift-sync-online-btn').addEventListener('click', async () => {
    try {
      await apiPost('/api/host/gift/config', { useOnlineCount: true });
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-gift-draw-btn').addEventListener('click', async () => {
    try {
      const data = await apiPost('/api/host/gift/draw');
      if (data.state) {
        serverState = data.state;
        renderHost();
      }
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-gift-reset-btn').addEventListener('click', () =>
    apiPost('/api/host/gift/reset').catch((err) => alert(err.message))
  );

  $('p-gift-register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const boxNumber = Number($('p-gift-box-input').value);
    try {
      await apiPost('/api/player/gift/register', { playerId: playerState.id, boxNumber });
      $('p-gift-feedback').textContent = `✅ ลงทะเบียนกล่องเบอร์ ${boxNumber} เรียบร้อย!`;
    } catch (err) {
      $('p-gift-feedback').textContent = err.message;
    }
  });

  $('p-lobby-gift-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const boxNumber = Number($('p-lobby-gift-input').value);
    try {
      await apiPost('/api/player/gift/register', { playerId: playerState.id, boxNumber });
      $('p-lobby-gift-feedback').textContent = `✅ ลงทะเบียนกล่องเบอร์ ${boxNumber} เรียบร้อย!`;
    } catch (err) {
      $('p-lobby-gift-feedback').textContent = err.message;
    }
  });

  $('host-lucky-exclude').addEventListener('change', renderHost);

  $('host-lucky-draw-btn').addEventListener('click', async () => {
    const btn = $('host-lucky-draw-btn');
    const prize = $('host-lucky-prize').value.trim() || '🎁 ของรางวัลพิเศษ';
    const excludeWinners = $('host-lucky-exclude').checked;
    try {
      btn.disabled = true;
      const data = await apiPost('/api/host/lucky/draw', { prize, excludeWinners });
      if (data.state) {
        serverState = data.state;
        renderHost();
      }
    } catch (err) {
      stopLuckyTumbler();
      btn.disabled = false;
      alert(err.message);
    }
  });

  $('host-lucky-reset-btn').addEventListener('click', () =>
    apiPost('/api/host/lucky/reset').catch((err) => alert(err.message))
  );

  $('host-launch-selected-btn').addEventListener('click', () => {
    hostStep = 'play';
    apiPost('/api/host/mode', { mode: selectedGameMode }).catch((err) => alert(err.message));
  });

  $('host-back-select-btn').addEventListener('click', () => {
    hostStep = 'select';
    renderHost();
  });

  $('host-race-start-btn').addEventListener('click', async () => {
    try {
      await apiPost('/api/host/race/start');
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-race-reset-btn').addEventListener('click', () => apiPost('/api/host/race/reset'));

  const sendRaceAction = async (action) => {
    try {
      const res = await apiPost('/api/player/race/action', { playerId: playerState.id, action });
      playerState = res.player;
      $('p-race-feedback').textContent = '';
      renderPlayer();
    } catch (err) {
      $('p-race-feedback').textContent = err.message;
    }
  };
  $('p-race-run-btn').addEventListener('click', () => sendRaceAction('run'));
  $('p-race-boost-btn').addEventListener('click', () => sendRaceAction('boost'));
  $('p-race-sabo-btn').addEventListener('click', () => sendRaceAction('sabotage'));

  $('host-vote-next-btn').addEventListener('click', () => apiPost('/api/host/vote/next'));
  $('host-vote-reveal-btn').addEventListener('click', () => apiPost('/api/host/vote/reveal'));
  $('host-vote-restart-btn').addEventListener('click', () => apiPost('/api/host/vote/next', { restart: true }));

  $('host-bomb-start-btn').addEventListener('click', async () => {
    try {
      await apiPost('/api/host/bomb/start');
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-bomb-reset-btn').addEventListener('click', () => apiPost('/api/host/bomb/reset'));

  $('host-bingo-draw-btn').addEventListener('click', async () => {
    try {
      await apiPost('/api/host/bingo/draw');
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-bingo-auto-btn').addEventListener('click', async () => {
    if (!serverState || !serverState.bingo) return;
    const enabled = !serverState.bingo.autoDraw;
    const intervalSec = Number($('host-bingo-interval').value) || 8;
    try {
      await apiPost('/api/host/bingo/auto', { enabled, intervalSec });
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-bingo-interval').addEventListener('change', async () => {
    if (!serverState || !serverState.bingo) return;
    const intervalSec = Number($('host-bingo-interval').value) || 8;
    if (serverState.bingo.autoDraw) {
      try {
        await apiPost('/api/host/bingo/auto', { enabled: true, intervalSec });
      } catch (err) {
        alert(err.message);
      }
    }
  });
  $('host-bingo-reset-btn').addEventListener('click', () => apiPost('/api/host/bingo/reset'));

  $('host-quiz-auto-btn').addEventListener('click', async () => {
    if (!serverState || !serverState.quiz) return;
    try {
      await apiPost('/api/host/quiz/auto', { enabled: !serverState.quiz.autoMode });
    } catch (err) {
      alert(err.message);
    }
  });
  $('host-quiz-next-btn').addEventListener('click', () => apiPost('/api/host/quiz/next'));
  $('host-quiz-reveal-btn').addEventListener('click', () => apiPost('/api/host/quiz/reveal'));
  $('host-quiz-restart-btn').addEventListener('click', () => apiPost('/api/host/quiz/next', { restart: true }));
  $('reset-scores-btn').addEventListener('click', async () => {
    try {
      await apiPost('/api/host/reset-scores');
      hostStep = 'select';
      renderHost();
    } catch (err) {
      alert(err.message);
    }
  });

  // Avatar selection
  document.querySelectorAll('.avatar-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.avatar-opt').forEach((b) => b.classList.remove('is-selected'));
      btn.classList.add('is-selected');
      selectedAvatar = btn.dataset.avatar;
    });
  });

  // Player Join
  $('player-join-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('player-name-input').value.trim();
    if (!name) return;
    try {
      const STORAGE_DEVICE_ID = 'i24_device_id';
      let deviceId = localStorage.getItem(STORAGE_DEVICE_ID);
      if (!deviceId) {
        deviceId = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem(STORAGE_DEVICE_ID, deviceId);
      }
      const data = await apiPost('/api/join', {
        name,
        avatar: selectedAvatar,
        deviceId,
        playerId: localStorage.getItem(STORAGE_PLAYER_ID) || undefined
      });
      localStorage.setItem(STORAGE_PLAYER_ID, data.player.id);
      playerState = data.player;
      serverState = data.state;
      render();
    } catch (err) {
      alert(err.message);
    }
  });

  // Player Claim Bingo
  $('p-bingo-claim-btn').addEventListener('click', async () => {
    try {
      const data = await apiPost('/api/player/bingo/claim', { playerId: playerState.id });
      playerState = data.player;
      $('p-bingo-feedback').textContent = '🎉 BINGO สำเร็จ! ชื่อของคุณขึ้นจอใหญ่แล้ว!';
      launchConfetti();
      renderPlayer();
    } catch (err) {
      $('p-bingo-feedback').textContent = err.message;
    }
  });

  // Custom Dialog (with closedby="any" fallback for older Safari)
  const customDialog = $('custom-dialog');
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    customDialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, customDialog);
    });
    customDialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, customDialog)) customDialog.close();
    });
  }

  const populateTimerSettings = () => {
    const s = serverState && serverState.settings;
    if (!s) return;
    $('set-bingo-interval').value = String(s.bingoAutoIntervalSec);
    $('set-quiz-duration').value = String(s.quizDurationSec);
    $('set-quiz-reveal').value = String(s.quizRevealWaitSec);
    $('set-bomb-min').value = String(s.bombMinSec);
    $('set-bomb-max').value = String(s.bombMaxSec);
    $('set-lucky-sec').value = String(s.luckyDrawSec);
  };

  const syncCustomDialogPanels = () => {
    const val = $('custom-game-select').value;
    $('add-bingo-word-form').hidden = val !== 'bingo';
    $('add-quiz-form').hidden = val !== 'quiz';
    $('add-vote-form').hidden = val !== 'vote';
    $('timer-settings-form').hidden = val !== 'timers';
    if (val === 'timers') populateTimerSettings();
    $('custom-dialog-feedback').textContent = '';
  };

  $('custom-game-select').addEventListener('change', syncCustomDialogPanels);

  $('open-custom-dialog-btn').addEventListener('click', () => {
    if (['bingo', 'quiz', 'vote'].includes(selectedGameMode)) {
      $('custom-game-select').value = selectedGameMode;
    } else if (['bomb', 'lucky'].includes(selectedGameMode)) {
      $('custom-game-select').value = 'timers';
    }
    syncCustomDialogPanels();
    customDialog.showModal();
  });

  $('timer-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        bingoAutoIntervalSec: Number($('set-bingo-interval').value),
        quizDurationSec: Number($('set-quiz-duration').value),
        quizRevealWaitSec: Number($('set-quiz-reveal').value),
        bombMinSec: Number($('set-bomb-min').value),
        bombMaxSec: Number($('set-bomb-max').value),
        luckyDrawSec: Number($('set-lucky-sec').value)
      };
      const data = await apiPost('/api/host/settings', payload);
      if (data.state) serverState = data.state;
      populateTimerSettings();
      $('custom-dialog-feedback').textContent = '✅ บันทึกเวลาของทุกเกมเรียบร้อยแล้ว!';
    } catch (err) {
      $('custom-dialog-feedback').textContent = err.message;
    }
  });

  $('open-rules-dialog-btn').addEventListener('click', () => {
    $('rules-dialog').showModal();
  });

  $('open-fair-dialog-btn').addEventListener('click', () => {
    $('fair-dialog').showModal();
  });

  $('add-bingo-word-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('new-bingo-word');
    try {
      await apiPost('/api/host/bingo/words', { word: input.value });
      input.value = '';
      $('custom-dialog-feedback').textContent = '✅ เพิ่มคำบิงโกเรียบร้อย!';
    } catch (err) {
      $('custom-dialog-feedback').textContent = err.message;
    }
  });

  $('add-quiz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const prompt = $('new-quiz-prompt').value;
    const choices = Array.from(document.querySelectorAll('.new-choice')).map((el) => el.value);
    const correctIndex = Number($('new-quiz-correct').value);
    const explanation = $('new-quiz-explain').value;
    try {
      await apiPost('/api/host/quiz/question', { prompt, choices, correctIndex, explanation });
      e.target.reset();
      $('custom-dialog-feedback').textContent = '✅ เพิ่มคำถามเข้าเกมเรียบร้อย!';
    } catch (err) {
      $('custom-dialog-feedback').textContent = err.message;
    }
  });

  $('clear-quiz-questions-btn').addEventListener('click', async () => {
    try {
      await apiPost('/api/host/quiz/clear');
      $('custom-dialog-feedback').textContent = '🗑️ ล้างคำถามเดิมแล้ว เพิ่มคำถามใหม่ของคุณได้เลย!';
    } catch (err) {
      $('custom-dialog-feedback').textContent = err.message;
    }
  });

  $('add-vote-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiPost('/api/host/vote/question', {
        prompt: $('new-vote-prompt').value,
        optionA: $('new-vote-a').value,
        optionB: $('new-vote-b').value
      });
      e.target.reset();
      $('custom-dialog-feedback').textContent = '✅ เพิ่มโจทย์เสียงข้างมากเรียบร้อย!';
    } catch (err) {
      $('custom-dialog-feedback').textContent = err.message;
    }
  });

  $('clear-vote-questions-btn').addEventListener('click', async () => {
    try {
      await apiPost('/api/host/vote/clear');
      $('custom-dialog-feedback').textContent = '🗑️ ล้างโจทย์เสียงข้างมากเดิมแล้ว เพิ่มโจทย์ใหม่ได้เลย!';
    } catch (err) {
      $('custom-dialog-feedback').textContent = err.message;
    }
  });

  // Init
  (async () => {
    if (role === 'host') {
      loadJoinInfo();
    }
    await refreshPlayerPrivateState();
    connectEvents();
    render();
  })();
})();
