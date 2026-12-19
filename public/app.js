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
    quiz: '⚡ ทายคำกวนๆ',
    vote: '⚖️ เสียงข้างมาก',
    bomb: '💣 ระเบิด Prod Bug',
    race: '🏁 วิ่งแข่งสัตว์'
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

  function renderHost() {
    if (!serverState) return;
    const mode = serverState.mode;
    $('host-player-count').textContent = String(serverState.players.length);

    if (mode !== 'lobby') {
      hostStep = 'play';
    } else if (hostStep === 'play') {
      hostStep = 'select';
    }

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.hostStep === hostStep);
    });

    $('host-select').hidden = hostStep !== 'select';
    $('host-lobby').hidden = hostStep !== 'qr';
    $('host-bingo').hidden = hostStep !== 'play' || mode !== 'bingo';
    $('host-quiz').hidden = hostStep !== 'play' || mode !== 'quiz';
    $('host-vote').hidden = hostStep !== 'play' || mode !== 'vote';
    $('host-bomb').hidden = hostStep !== 'play' || mode !== 'bomb';
    $('host-race').hidden = hostStep !== 'play' || mode !== 'race';

    const selectedLabel = GAME_LABELS[selectedGameMode] || 'เกมปาร์ตี้';
    $('host-selected-game-badge').textContent = `เกมที่เลือก: ${selectedLabel}`;
    $('host-launch-selected-btn').textContent = `🚀 เริ่มเกม ${selectedLabel} เลย!`;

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
        li.className = `player-chip ${idx === 0 ? 'is-featured' : ''}`;
        li.style.animationDelay = `${Math.min(idx * 45, 360)}ms`;

        const avatarSpan = document.createElement('span');
        avatarSpan.className = 'player-chip-avatar';
        avatarSpan.textContent = p.avatar;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-chip-name';
        nameSpan.textContent = p.name;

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
    if (bingo.winners.length > 0) {
      winnersBox.hidden = false;
      winnersBox.textContent = `🎉 BINGO WINNERS: ${bingo.winners.map((w) => `${w.avatar} ${w.name} (${w.time})`).join(' • ')}`;
      if (bingo.winners.length > prevWinnerCount) {
        launchConfetti();
      }
    } else {
      winnersBox.hidden = true;
    }
    prevWinnerCount = bingo.winners.length;

    // Quiz host
    const quiz = serverState.quiz;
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

    // Race host
    const race = serverState.race;
    if (race) {
      $('host-race-status-badge').textContent =
        race.phase === 'racing' ? 'RACING!' : race.phase === 'finished' ? 'FINISHED 🏁' : 'READY';
      const track = $('host-race-track');
      track.innerHTML = '';
      const sortedRunners = [...race.runners].sort((a, b) => b.pos - a.pos);
      sortedRunners.forEach((runner) => {
        const lane = document.createElement('div');
        lane.className = 'race-lane';
        const meta = document.createElement('div');
        meta.className = 'race-lane-meta';
        const statusTag = runner.isStunned ? ' 🍌สะดุด!' : runner.isBoosted ? ' ☕x2!' : '';
        meta.innerHTML = `<span>${runner.avatar} ${runner.name}${statusTag}</span><span>${runner.pos}%</span>`;
        const barBg = document.createElement('div');
        barBg.className = 'race-bar-bg';
        const fill = document.createElement('div');
        fill.className = 'race-bar-fill';
        fill.style.inlineSize = `${runner.pos}%`;
        const icon = document.createElement('span');
        icon.className = 'race-runner-icon';
        icon.textContent = runner.avatar;
        icon.style.insetInlineStart = `${Math.max(4, Math.min(96, runner.pos))}%`;
        barBg.append(fill, icon);
        lane.append(meta, barBg);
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
  }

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
      quiz: 'ทายคำกวนๆ',
      vote: 'เสียงข้างมาก',
      bomb: 'ระเบิดเวลา',
      race: 'วิ่งแข่งสัตว์'
    };
    $('p-mode-badge').textContent = modeLabels[mode] || mode;

    $('player-lobby').hidden = mode !== 'lobby';
    $('player-bingo').hidden = mode !== 'bingo';
    $('player-quiz').hidden = mode !== 'quiz';
    $('player-vote').hidden = mode !== 'vote';
    $('player-bomb').hidden = mode !== 'bomb';
    $('player-race').hidden = mode !== 'race';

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
        if (idx === 12) btn.classList.add('is-free');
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

      const claimBtn = $('p-bingo-claim-btn');
      claimBtn.disabled = !playerState.hasBingoLine || playerState.bingoWon;
      claimBtn.textContent = playerState.bingoWon ? '🏆 คุณ BINGO แล้ว!' : '🎉 กดเพื่อ BINGO!';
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
          if (quiz.phase === 'reveal') {
            if (idx === q.correctIndex) btn.classList.add('is-correct');
            else if (myAns && myAns.choiceIndex === idx) btn.classList.add('is-wrong');
            btn.disabled = true;
          } else if (myAns) {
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
          if (myAns && myAns.isCorrect) {
            resultEl.textContent = `✅ ถูกต้อง! +${myAns.points} คะแนน`;
          } else if (myAns) {
            resultEl.textContent = `❌ ผิดจ้า! ${q.explanation || ''}`;
          } else {
            resultEl.textContent = `⏰ หมดเวลา! ${q.explanation || ''}`;
          }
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
      $('p-race-fill').style.inlineSize = `${myRace.pos}%`;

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
  }

  function render() {
    $('view-landing').hidden = Boolean(role);
    $('view-host').hidden = role !== 'host';
    $('view-player').hidden = role !== 'player';
    $('switch-role-btn').hidden = role !== 'host';

    if (role === 'host') {
      $('role-subtitle').textContent = 'โหมด Host (หน้าจอหลัก)';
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
    if (serverState.mode === 'quiz') {
      const quiz = serverState.quiz;
      let label = '⏱️ --';
      if (quiz.phase === 'question') {
        const elapsed = Math.floor((Date.now() - quiz.questionStartedAt) / 1000);
        const rem = Math.max(0, quiz.durationSec - elapsed);
        label = `⏱️ ${rem}s`;
      } else if (quiz.phase === 'reveal') {
        label = '👀 เฉลย';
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
  $('switch-role-btn').addEventListener('click', () => {
    setRole(role === 'host' ? 'player' : 'host');
  });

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
    loadJoinInfo();
    if (serverState && serverState.mode !== 'lobby') {
      apiPost('/api/host/mode', { mode: 'lobby' }).catch((err) => alert(err.message));
    } else {
      renderHost();
    }
  };

  $('start-bingo-from-lobby').addEventListener('click', () => selectGameForQr('bingo'));
  $('start-quiz-from-lobby').addEventListener('click', () => selectGameForQr('quiz'));
  $('start-vote-from-lobby').addEventListener('click', () => selectGameForQr('vote'));
  $('start-bomb-from-lobby').addEventListener('click', () => selectGameForQr('bomb'));
  $('start-race-from-lobby').addEventListener('click', () => selectGameForQr('race'));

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
  $('host-bingo-reset-btn').addEventListener('click', () => apiPost('/api/host/bingo/reset'));

  $('host-quiz-next-btn').addEventListener('click', () => apiPost('/api/host/quiz/next'));
  $('host-quiz-reveal-btn').addEventListener('click', () => apiPost('/api/host/quiz/reveal'));
  $('host-quiz-restart-btn').addEventListener('click', () => apiPost('/api/host/quiz/next', { restart: true }));
  $('reset-scores-btn').addEventListener('click', () => apiPost('/api/host/reset-scores'));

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
      const data = await apiPost('/api/join', { name, avatar: selectedAvatar });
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

  $('open-custom-dialog-btn').addEventListener('click', () => {
    $('custom-dialog-feedback').textContent = '';
    customDialog.showModal();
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
