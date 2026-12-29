(() => {
  'use strict';

  /* ============================================================
     Configuration
     ============================================================ */

  const COLS = 20;
  const ROWS = 20;
  const APPLES_PER_LEVEL = 3;
  const MAX_LEVEL = 9;
  const BASE_TICK_MS = 165;
  const SPEED_STEP_MS = 12;
  const MIN_TICK_MS = 72;
  const POINTS_PER_APPLE = 10;
  const SWIPE_THRESHOLD = 24;
  const STORE_BEST = 'snake.best.v1';
  const STORE_SOUND = 'snake.sound.v1';
  const STORE_MODE = 'snake.mode.v1';
  const WRAP_FX_SECONDS = 0.42;
  const TAU = Math.PI * 2;

  const MODE_DESC = {
    infinity: 'Walls wrap you to the other side. Only your tail can end the run.',
    classic: 'Walls end the run. Stay inside the board and dodge your own tail.',
  };

  const DIRS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };

  const KEY_TO_DIR = {
    ArrowUp: 'up',
    KeyW: 'up',
    ArrowDown: 'down',
    KeyS: 'down',
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
  };

  const COLORS = {
    boardBase: '#daeacc',
    boardLight: '#e4f0da',
    ink: '#173a2d',
    tomato: '#e4573d',
  };

  const PARTICLE_COLORS = ['#e4573d', '#f2c14e', '#d8ef7b', '#fff9ec', '#3f7c5b', '#24563f'];

  // Faint four-leaf clovers scattered across the lawn (grid coordinates).
  const CLOVERS = [
    [1, 2], [17, 3], [3, 16], [16, 17], [13, 5],
    [6, 6], [18, 11], [1, 12], [9, 17],
  ];

  /* ============================================================
     DOM
     ============================================================ */

  const $ = (id) => document.getElementById(id);

  const canvas = $('gameCanvas');
  const ctx = canvas.getContext('2d');
  const boardWrap = $('boardWrap');
  const overlayEl = $('overlay');
  const overlayEyebrow = $('overlayEyebrow');
  const overlayTitle = $('overlayTitle');
  const overlayText = $('overlayText');
  const overlayBtn = $('overlayBtn');
  const overlayHint = $('overlayHint');

  const scoreEl = $('score');
  const bestEl = $('best');
  const bestCardEl = $('bestCard');
  const levelEl = $('level');
  const levelFillEl = $('levelFill');

  const speedPanelEl = $('speedPanel');
  const paceBadgeEl = $('paceBadge');
  const paceDescEl = $('paceDesc');
  const speedTrackEl = $('speedTrack');
  const speedFillEl = $('speedFill');
  const speedLevelEl = $('speedLevel');
  const speedFracEl = $('speedFrac');

  const pauseBtn = $('pauseBtn');
  const pauseLabel = $('pauseLabel');
  const newBtn = $('newBtn');
  const soundBtn = $('soundBtn');
  const soundLabel = $('soundLabel');
  const liveRegion = $('liveRegion');
  const dpadButtons = Array.from(document.querySelectorAll('.dpad-btn'));
  const modeDescEl = $('modeDesc');
  const modeButtons = Array.from(document.querySelectorAll('.mode-btn'));

  if (!ctx) {
    overlayEyebrow.textContent = 'Oh no';
    overlayTitle.textContent = 'Canvas unavailable';
    overlayText.textContent = 'Your browser cannot draw the game board. Try a newer browser to play Snake.';
    overlayBtn.hidden = true;
    overlayHint.hidden = true;
    return;
  }

  /* ============================================================
     Storage + preferences
     ============================================================ */

  function readStore(key, fallback) {
    try {
      const value = window.localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch {
      return fallback;
    }
  }

  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Storage may be unavailable (private mode, blocked cookies) — the game still works.
    }
  }

  let best = Math.max(0, Number.parseInt(readStore(STORE_BEST, '0'), 10) || 0);
  let soundOn = readStore(STORE_SOUND, 'on') !== 'off';
  // Infinity is the default: walls wrap, and only the snake's own body is fatal.
  const savedMode = readStore(STORE_MODE, 'infinity');
  const initialMode = savedMode === 'classic' ? 'classic' : 'infinity';

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduceMotion = motionQuery.matches;

  if (typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', (event) => {
      reduceMotion = event.matches;
    });
  } else if (typeof motionQuery.addListener === 'function') {
    motionQuery.addListener((event) => {
      reduceMotion = event.matches;
    });
  }

  /* ============================================================
     Game state
     ============================================================ */

  const game = {
    state: 'idle', // idle | running | paused | over
    mode: initialMode, // infinity | classic
    snake: [],
    direction: { ...DIRS.right },
    queue: [],
    food: null,
    score: 0,
    eaten: 0,
    level: 1,
    won: false,
    newBest: false,
    bestAtStart: 0,
    overReason: null,
    accumulator: 0,
    particles: [],
    popups: [],
    hitFlash: 0,
    wrapFx: null, // { elapsed, duration, slideDuration, dir, exit, enter } while the wrap effect plays
  };

  const view = {
    width: 0,
    height: 0,
    cell: 0,
    ox: 0,
    oy: 0,
  };

  let lastTime = performance.now();
  let audioCtx = null;
  let swipe = null;

  /* ============================================================
     Small helpers
     ============================================================ */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function tickMs() {
    return Math.max(MIN_TICK_MS, BASE_TICK_MS - (game.level - 1) * SPEED_STEP_MS);
  }

  function isSameDir(a, b) {
    return a.x === b.x && a.y === b.y;
  }

  function isOppositeDir(a, b) {
    return a.x === -b.x && a.y === -b.y;
  }

  function restartAnimation(el, className = 'is-bumping') {
    el.classList.remove(className);
    // Force a reflow so the animation can restart immediately.
    void el.offsetWidth;
    el.classList.add(className);
  }

  function clearBumps() {
    [scoreEl, bestCardEl, levelEl, speedPanelEl].forEach((el) => {
      el.classList.remove('is-bumping');
    });
  }

  function announce(message) {
    liveRegion.textContent = '';
    window.setTimeout(() => {
      liveRegion.textContent = message;
    }, 40);
  }

  function paceName(level) {
    if (level >= MAX_LEVEL) return 'Top speed';
    if (level >= 7) return 'Fast';
    if (level >= 5) return 'Quick';
    if (level >= 3) return 'Brisk';
    return 'Steady';
  }

  /* ============================================================
     Sound (synthesised with the Web Audio API — no files needed)
     ============================================================ */

  function ensureAudio() {
    if (!soundOn) return null;

    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;

    if (!audioCtx) {
      try {
        audioCtx = new AudioCtor();
      } catch {
        audioCtx = null;
      }
    }

    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    return audioCtx;
  }

  function tone(freq, startOffset, duration, type = 'triangle', volume = 0.05, endFreq = null) {
    if (!soundOn) return;

    const context = ensureAudio();
    if (!context) return;

    try {
      const t0 = context.currentTime + 0.015 + startOffset;
      const osc = context.createOscillator();
      const gain = context.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
      }

      const peak = Math.max(0.0002, volume);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

      osc.connect(gain);
      gain.connect(context.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.04);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected.
        }
      };
    } catch {
      // Audio is a nicety; never let it interrupt the game.
    }
  }

  function playStartSound() {
    [392, 523.25, 659.25].forEach((freq, index) => {
      tone(freq, index * 0.075, 0.14, 'triangle', 0.05);
    });
  }

  function playEatSound() {
    tone(587.33, 0, 0.085, 'triangle', 0.06);
    tone(880, 0.065, 0.13, 'triangle', 0.055);
  }

  function playLevelUpSound() {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
      tone(freq, index * 0.075, 0.16, 'triangle', 0.052);
    });
  }

  function playPauseSound(resuming) {
    tone(resuming ? 523.25 : 392, 0, 0.09, 'sine', 0.045);
  }

  function playCrashSound() {
    tone(196, 0, 0.22, 'sawtooth', 0.032, 70);
    tone(146.83, 0.06, 0.34, 'triangle', 0.05, 60);
  }

  function playWrapSound() {
    tone(349.23, 0, 0.1, 'sine', 0.038, 587.33);
  }

  function playWinSound() {
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, index) => {
      tone(freq, index * 0.09, 0.26, 'triangle', 0.052);
    });
  }

  function updateSoundButton() {
    soundBtn.classList.toggle('is-muted', !soundOn);
    soundBtn.setAttribute('aria-label', soundOn ? 'Turn sound off' : 'Turn sound on');
    soundLabel.textContent = soundOn ? 'Sound on' : 'Sound off';
  }

  function toggleSound() {
    soundOn = !soundOn;
    writeStore(STORE_SOUND, soundOn ? 'on' : 'off');
    updateSoundButton();

    if (soundOn) {
      ensureAudio();
      tone(659.25, 0, 0.11, 'triangle', 0.05);
    }
  }

  /* ============================================================
     UI
     ============================================================ */

  function updateUI() {
    scoreEl.textContent = String(game.score);
    bestEl.textContent = String(Math.max(best, game.score));
    levelEl.textContent = String(game.level);

    const progress = game.level >= MAX_LEVEL ? APPLES_PER_LEVEL : game.eaten % APPLES_PER_LEVEL;
    const percent = (progress / APPLES_PER_LEVEL) * 100;

    speedFillEl.style.width = `${percent}%`;
    levelFillEl.style.width = `${percent}%`;
    speedTrackEl.setAttribute('aria-valuenow', String(progress));

    if (game.level >= MAX_LEVEL) {
      speedLevelEl.textContent = `Level ${game.level} · Max`;
      speedFracEl.textContent = 'Top speed';
      paceDescEl.textContent = "You're at top speed. Keep your cool.";
    } else {
      const remaining = APPLES_PER_LEVEL - progress;
      speedLevelEl.textContent = `Level ${game.level}`;
      speedFracEl.textContent = `${progress} / ${APPLES_PER_LEVEL} apples`;
      paceDescEl.textContent = `Eat ${remaining} more apple${remaining === 1 ? '' : 's'} to hit level ${game.level + 1}.`;
    }

    paceBadgeEl.textContent = paceName(game.level);
  }

  function syncModeUI() {
    modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === game.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    modeDescEl.textContent = MODE_DESC[game.mode];
    boardWrap.dataset.mode = game.mode;
  }

  function setMode(mode, { persist = true } = {}) {
    if (mode !== 'infinity' && mode !== 'classic') return;
    if (game.mode === mode) return;

    game.mode = mode;
    if (persist) writeStore(STORE_MODE, mode);
    syncModeUI();

    // Mode only changes between runs, so refresh the welcome/result screen copy.
    if (game.state === 'idle' || game.state === 'over') {
      showOverlay(false);
    }
  }

  function syncControls() {
    const running = game.state === 'running';
    const paused = game.state === 'paused';
    const inRun = running || paused;

    pauseBtn.disabled = !inRun;
    pauseBtn.classList.toggle('is-resume', paused);
    pauseLabel.textContent = paused ? 'Resume' : 'Pause';
    pauseBtn.setAttribute('aria-label', paused ? 'Resume game' : 'Pause game');

    const padDisabled = paused || game.state === 'over';
    dpadButtons.forEach((btn) => {
      btn.disabled = padDisabled;
    });

    // Lock the mode while a run is in progress so nobody switches rules mid-game.
    modeButtons.forEach((btn) => {
      btn.disabled = inRun;
    });

    boardWrap.dataset.state = game.state;
  }

  function showOverlay(focus = true) {
    const kind = game.state;
    const isInfinity = game.mode === 'infinity';
    let eyebrow = isInfinity ? 'Infinity mode' : 'Classic arcade';
    let title = 'Ready to slither?';
    let text = isInfinity
      ? 'Eat apples, grow longer, and slip through walls. Only your own tail can end the run.'
      : "Eat apples, grow longer, and don't run into anything. Not even yourself.";
    let button = 'Start game';
    let hint = 'or press <kbd>Space</kbd>';

    if (kind === 'paused') {
      eyebrow = 'Take a breather';
      title = 'Paused';
      text = 'Your snake is waiting right where you left it.';
      button = 'Resume';
      hint = 'or press <kbd>Space</kbd> to keep going';
    } else if (kind === 'over') {
      const points = game.score === 1 ? 'point' : 'points';

      if (game.won) {
        eyebrow = 'Board cleared';
        title = 'Perfectly full!';
        text = `You filled every square for ${game.score} points. That is a lot of apples.`;
        button = 'Play again';
        hint = 'Press <kbd>Space</kbd> to play again';
      } else if (game.newBest) {
        eyebrow = 'New personal best';
        title = 'You beat your best!';
        text = `A score of ${game.score} ${points}. Your snake is very proud of you.`;
        button = 'Play again';
        hint = 'Press <kbd>Space</kbd> to play again';
      } else if (game.score === 0) {
        eyebrow = 'Game over';
        title = 'A tiny stumble.';
        text = game.overReason === 'self' || isInfinity
          ? 'You tripped over your own tail before your first apple. It happens.'
          : 'You found the wall before your first apple. Shake it off and try again.';
        button = 'Play again';
        hint = 'Press <kbd>Space</kbd> to play again';
      } else {
        eyebrow = 'Game over';
        title = 'So close!';
        text = `You scored ${game.score} ${points}. Your best is ${best}. Think you can top it?`;
        button = 'Play again';
        hint = 'Press <kbd>Space</kbd> to play again';
      }
    }

    overlayEyebrow.textContent = eyebrow;
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayBtn.textContent = button;
    overlayHint.innerHTML = hint;
    overlayEl.hidden = false;

    if (focus) {
      window.requestAnimationFrame(() => {
        if (!overlayEl.hidden && game.state === kind) {
          overlayBtn.focus({ preventScroll: true });
        }
      });
    }
  }

  function focusBoard() {
    boardWrap.focus({ preventScroll: true });
  }

  function focusPrimaryControl() {
    if (game.state === 'running') {
      focusBoard();
    } else if (!overlayEl.hidden) {
      overlayBtn.focus({ preventScroll: true });
    }
  }

  /* ============================================================
     Core game flow
     ============================================================ */

  function initialSnake() {
    const y = Math.floor(ROWS / 2);
    const headX = Math.floor(COLS / 2) + 1;
    return [
      { x: headX, y },
      { x: headX - 1, y },
      { x: headX - 2, y },
      { x: headX - 3, y },
    ];
  }

  function spawnFood() {
    const occupied = new Set(game.snake.map((segment) => segment.y * COLS + segment.x));
    const free = [];

    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (!occupied.has(y * COLS + x)) {
          free.push({ x, y });
        }
      }
    }

    if (free.length === 0) return null;
    return free[Math.floor(Math.random() * free.length)];
  }

  function resetRun() {
    game.snake = initialSnake();
    game.direction = { ...DIRS.right };
    game.queue = [];
    game.score = 0;
    game.eaten = 0;
    game.level = 1;
    game.won = false;
    game.newBest = false;
    game.overReason = null;
    game.accumulator = 0;
    game.particles = [];
    game.popups = [];
    game.hitFlash = 0;
    game.wrapFx = null;
    game.food = spawnFood();
    game.bestAtStart = best;
    clearBumps();
  }

  function startGame() {
    ensureAudio();
    resetRun();
    game.state = 'running';
    overlayEl.hidden = true;
    syncControls();
    updateUI();
    focusBoard();
    playStartSound();
    announce(`Game started in ${game.mode} mode. Use the arrow keys or W A S D to steer.`);
    lastTime = performance.now();
  }

  function pauseGame({ silent = false, focus = true } = {}) {
    if (game.state !== 'running') return;

    game.state = 'paused';
    game.accumulator = 0;
    syncControls();
    showOverlay(focus);

    if (!silent) {
      playPauseSound(false);
      announce('Game paused.');
    }
  }

  function resumeGame() {
    if (game.state !== 'paused') return;

    game.state = 'running';
    game.accumulator = 0;
    overlayEl.hidden = true;
    lastTime = performance.now();
    syncControls();
    focusBoard();
    playPauseSound(true);
    announce('Game resumed.');
  }

  function togglePause() {
    if (game.state === 'running') {
      pauseGame();
    } else if (game.state === 'paused') {
      resumeGame();
    }
  }

  function queueDirection(name) {
    const next = DIRS[name];
    if (!next) return false;

    // From the welcome screen, a valid direction starts a fresh game right away.
    if (game.state === 'idle') {
      if (isOppositeDir(next, game.direction)) return false;
      const turning = !isSameDir(next, game.direction);
      startGame();
      if (turning) {
        game.direction = { ...next };
      }
      return true;
    }

    if (game.state !== 'running') return false;

    const base = game.queue.length ? game.queue[game.queue.length - 1] : game.direction;
    if (isSameDir(next, base) || isOppositeDir(next, base)) return false;
    if (game.queue.length >= 2) return false;

    game.queue.push({ ...next });
    return true;
  }

  function addPopup(x, y, text, color, scale = 1, life = 0.85) {
    game.popups.push({
      x,
      y,
      text,
      color,
      scale,
      life,
      maxLife: life,
    });
  }

  function spawnBurst(x, y, count = 14, power = 1) {
    const total = reduceMotion ? Math.max(4, Math.floor(count * 0.35)) : count;

    for (let i = 0; i < total; i += 1) {
      const angle = (TAU * i) / total + (Math.random() - 0.5) * 0.55;
      const speed = (1.4 + Math.random() * 2.4) * power;
      const maxLife = 0.5 + Math.random() * 0.35 * power;

      game.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.9 * power,
        radius: 0.055 + Math.random() * 0.085,
        life: maxLife,
        maxLife,
        color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)],
        shape: Math.random() < 0.35 ? 'square' : 'circle',
        spin: Math.random() * TAU,
        spinSpeed: (Math.random() - 0.5) * 9,
      });
    }
  }

  function spawnWinConfetti() {
    for (let i = 0; i < 6; i += 1) {
      spawnBurst(
        COLS * (0.16 + Math.random() * 0.68),
        ROWS * (0.16 + Math.random() * 0.62),
        16,
        1.2,
      );
    }
  }

  function spawnWrapSparks(fx) {
    if (reduceMotion) return;

    const { dir } = fx;
    // Wall points in grid units (the canvas spans 0..COLS by 0..ROWS).
    const exitWall = {
      x: fx.exit.x + 0.5 + dir.x * 0.5,
      y: fx.exit.y + 0.5 + dir.y * 0.5,
    };
    const enterWall = {
      x: fx.enter.x + 0.5 - dir.x * 0.5,
      y: fx.enter.y + 0.5 - dir.y * 0.5,
    };
    const colors = ['#f2c14e', '#ffe9a8', '#d8ef7b', '#fff9ec'];

    // Sparks scatter along each wall: out of the exit, into the entry.
    for (const [point, side] of [[exitWall, 1], [enterWall, -1]]) {
      for (let i = 0; i < 7; i += 1) {
        const spread = (Math.random() - 0.5) * 2.4;
        const along = side * (0.3 + Math.random() * 1.1);
        const maxLife = 0.28 + Math.random() * 0.22;

        game.particles.push({
          x: point.x,
          y: point.y,
          vx: dir.x * along - dir.y * spread,
          vy: dir.y * along + dir.x * spread,
          radius: 0.045 + Math.random() * 0.06,
          life: maxLife,
          maxLife,
          color: colors[Math.floor(Math.random() * colors.length)],
          shape: Math.random() < 0.4 ? 'square' : 'circle',
          spin: Math.random() * TAU,
          spinSpeed: (Math.random() - 0.5) * 10,
        });
      }
    }
  }

  function handleEat(food) {
    const previousLevel = game.level;

    game.score += POINTS_PER_APPLE;
    game.eaten += 1;

    let isNewBest = false;
    if (game.score > best) {
      best = game.score;
      writeStore(STORE_BEST, best);
      isNewBest = true;
    }

    game.level = Math.min(MAX_LEVEL, 1 + Math.floor(game.eaten / APPLES_PER_LEVEL));

    spawnBurst(food.x + 0.5, food.y + 0.5);
    addPopup(food.x + 0.5, food.y + 0.42, `+${POINTS_PER_APPLE}`, '#c6452f', 1, 0.85);

    restartAnimation(scoreEl);
    if (isNewBest) restartAnimation(bestCardEl);

    if (game.level > previousLevel) {
      addPopup(COLS / 2, 2.45, `Level ${game.level}!`, COLORS.ink, 1.08, 1.25);
      restartAnimation(levelEl);
      restartAnimation(speedPanelEl);
      playLevelUpSound();
      announce(`Level ${game.level}. Your snake is getting faster.`);
    } else {
      playEatSound();
    }

    updateUI();
  }

  function step() {
    if (game.queue.length) {
      game.direction = game.queue.shift();
    }

    const head = game.snake[0];
    const dir = game.direction;
    let next = { x: head.x + dir.x, y: head.y + dir.y };
    let wrapped = false;

    // Walls. Infinity mode tunnels the head to the opposite edge; Classic ends the run.
    if (next.x < 0 || next.x >= COLS || next.y < 0 || next.y >= ROWS) {
      if (game.mode !== 'infinity') {
        endGame('wall');
        return;
      }
      next = {
        x: (next.x + COLS) % COLS,
        y: (next.y + ROWS) % ROWS,
      };
      wrapped = true;
    }

    const willEat = Boolean(game.food && next.x === game.food.x && next.y === game.food.y);

    // Self. The tail cell is safe when it is about to move away.
    const bodyLimit = willEat ? game.snake.length : game.snake.length - 1;
    for (let i = 0; i < bodyLimit; i += 1) {
      if (game.snake[i].x === next.x && game.snake[i].y === next.y) {
        endGame('self');
        return;
      }
    }

    game.snake.unshift(next);

    if (wrapped) {
      game.wrapFx = {
        elapsed: 0,
        duration: WRAP_FX_SECONDS,
        // The entering head slides in from the opposite wall within one tick,
        // so it always settles before the snake takes its next step.
        slideDuration: Math.max(0.075, Math.min(0.28, (tickMs() / 1000) * 0.95)),
        dir: { x: dir.x, y: dir.y },
        exit: { x: head.x, y: head.y },
        enter: { x: next.x, y: next.y },
      };
      spawnWrapSparks(game.wrapFx);
      playWrapSound();
    }

    if (!willEat) {
      game.snake.pop();
      return;
    }

    const eatenAt = { x: game.food.x, y: game.food.y };
    handleEat(eatenAt);

    if (game.snake.length >= COLS * ROWS) {
      game.food = null;
      endGame('won');
    } else {
      game.food = spawnFood();
    }
  }

  function endGame(reason) {
    game.state = 'over';
    game.won = reason === 'won';
    game.overReason = reason;
    game.accumulator = 0;
    game.queue = [];
    game.newBest = game.score > game.bestAtStart && game.score > 0;

    if (game.score > best) {
      best = game.score;
      writeStore(STORE_BEST, best);
    }

    if (reason === 'won') {
      spawnWinConfetti();
      playWinSound();
      announce(`Board cleared with ${game.score} points. Amazing!`);
    } else {
      game.hitFlash = 0.45;
      shakeBoard();
      playCrashSound();
      announce(`Game over. You scored ${game.score} ${game.score === 1 ? 'point' : 'points'}.`);
    }

    syncControls();
    updateUI();
    showOverlay(true);
  }

  function shakeBoard() {
    if (reduceMotion) return;
    restartAnimation(boardWrap, 'is-shaking');
  }

  boardWrap.addEventListener('animationend', (event) => {
    if (event.animationName === 'boardShake') {
      boardWrap.classList.remove('is-shaking');
    }
  });

  /* ============================================================
     Effects + main loop
     ============================================================ */

  function updateEffects(dt) {
    if (game.hitFlash > 0) {
      game.hitFlash = Math.max(0, game.hitFlash - dt);
    }
    if (game.wrapFx) {
      game.wrapFx.elapsed += dt;
      if (game.wrapFx.elapsed >= game.wrapFx.duration) {
        game.wrapFx = null;
      }
    }

    for (const p of game.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 4.8 * dt;
      p.vx *= Math.max(0, 1 - 1.2 * dt);
      p.vy *= Math.max(0, 1 - 0.35 * dt);
    }
    if (game.particles.length) {
      game.particles = game.particles.filter((p) => p.life > 0);
    }

    for (const pop of game.popups) {
      pop.life -= dt;
    }
    if (game.popups.length) {
      game.popups = game.popups.filter((pop) => pop.life > 0);
    }
  }

  function frame(now) {
    const dt = Math.min(0.06, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    if (game.state === 'running') {
      game.accumulator += dt * 1000;
      let steps = 0;

      while (game.state === 'running' && game.accumulator >= tickMs() && steps < 6) {
        game.accumulator -= tickMs();
        step();
        steps += 1;
      }

      if (game.state !== 'running') {
        game.accumulator = 0;
      }
    }

    updateEffects(dt);
    draw(now);
    window.requestAnimationFrame(frame);
  }

  /* ============================================================
     Canvas sizing + drawing helpers
     ============================================================ */

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
    const pixelHeight = Math.max(1, Math.round(rect.height * dpr));

    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    ctx.setTransform(pixelWidth / rect.width, 0, 0, pixelHeight / rect.height, 0, 0);

    view.width = rect.width;
    view.height = rect.height;
    view.cell = Math.min(rect.width / COLS, rect.height / ROWS);
    view.ox = (rect.width - view.cell * COLS) / 2;
    view.oy = (rect.height - view.cell * ROWS) / 2;

    draw(performance.now());
  }

  function roundRectPath(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function tracePath(points, dx = 0, dy = 0) {
    ctx.beginPath();
    ctx.moveTo(points[0].x + dx, points[0].y + dy);
    if (points.length === 1) {
      // A single-segment run (after a wrap seam) still draws a round dot.
      ctx.lineTo(points[0].x + dx, points[0].y + dy);
      return;
    }
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i].x + dx, points[i].y + dy);
    }
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeOutQuad(t) {
    return 1 - (1 - t) * (1 - t);
  }

  /* ============================================================
     Drawing
     ============================================================ */

  function draw(now) {
    if (!ctx || view.cell <= 0) return;

    ctx.clearRect(0, 0, view.width, view.height);

    drawBoard();
    if (game.food) drawFood(now);
    drawWrapFx();
    drawSnake();
    drawParticles();
    drawPopups();

    if (game.hitFlash > 0) {
      const alpha = Math.min(0.16, game.hitFlash * 0.38);
      ctx.save();
      ctx.fillStyle = `rgba(228, 87, 61, ${alpha})`;
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.restore();
    }
  }

  function drawBoard() {
    const { width, height, cell, ox, oy } = view;

    ctx.fillStyle = COLORS.boardBase;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = COLORS.boardLight;
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (((x + y) & 1) === 0) {
          // The tiny overlap avoids hairline seams when the canvas is scaled.
          ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.5, cell + 0.5);
        }
      }
    }

    const glow = ctx.createRadialGradient(
      width * 0.5, height * 0.42, Math.min(width, height) * 0.08,
      width * 0.5, height * 0.5, Math.max(width, height) * 0.72,
    );
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    glow.addColorStop(0.65, 'rgba(255, 255, 255, 0)');
    glow.addColorStop(1, 'rgba(23, 58, 45, 0.08)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    // Faint clover clusters.
    const leafRadius = cell * 0.085;
    const leafOffset = cell * 0.082;
    const leafOffsets = [
      [leafOffset, 0], [-leafOffset, 0], [0, leafOffset], [0, -leafOffset],
    ];

    for (const [gx, gy] of CLOVERS) {
      const px = ox + (gx + 0.5) * cell;
      const py = oy + (gy + 0.5) * cell;

      ctx.fillStyle = 'rgba(63, 124, 91, 0.2)';
      for (const [dx, dy] of leafOffsets) {
        ctx.beginPath();
        ctx.arc(px + dx, py + dy, leafRadius, 0, TAU);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(255, 251, 241, 0.55)';
      ctx.beginPath();
      ctx.arc(px, py, leafRadius * 0.55, 0, TAU);
      ctx.fill();
    }
  }

  function drawPortalGlow(cx, cy, radius, alpha) {
    if (alpha <= 0.001 || radius <= 0) return;

    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, `rgba(255, 246, 205, ${alpha})`);
    gradient.addColorStop(0.45, `rgba(242, 193, 78, ${alpha * 0.62})`);
    gradient.addColorStop(1, 'rgba(242, 193, 78, 0)');

    ctx.save();
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawWrapFx() {
    const fx = game.wrapFx;
    if (!fx) return;

    const { cell, ox, oy } = view;
    const { dir } = fx;
    const p = clamp(fx.elapsed / fx.duration, 0, 1);

    // Centres of the exit (old head) and entry (new head) cells.
    const exitX = ox + (fx.exit.x + 0.5) * cell;
    const exitY = oy + (fx.exit.y + 0.5) * cell;
    const enterX = ox + (fx.enter.x + 0.5) * cell;
    const enterY = oy + (fx.enter.y + 0.5) * cell;

    // The two spots on the wall where the snake slips out and back in.
    const exitWallX = exitX + dir.x * cell * 0.5;
    const exitWallY = exitY + dir.y * cell * 0.5;
    const enterWallX = enterX - dir.x * cell * 0.5;
    const enterWallY = enterY - dir.y * cell * 0.5;

    // Golden portals swell at both wall spots and fade out together.
    const swell = reduceMotion ? 1 : easeOutCubic(clamp(p / 0.7, 0, 1));
    const glowAlpha = (1 - p) * (reduceMotion ? 0.34 : 0.8);
    const glowRadius = cell * (0.5 + swell * (reduceMotion ? 0.4 : 0.95));

    drawPortalGlow(exitWallX, exitWallY, glowRadius, glowAlpha);
    drawPortalGlow(enterWallX, enterWallY, glowRadius, glowAlpha);

    if (reduceMotion) return;

    // A soft afterglow slides out through the exit wall as the head tunnels across.
    const slide = easeOutCubic(clamp(p / 0.75, 0, 1));
    const trailAlpha = Math.max(0, 1 - p) * 0.5;
    const travel = cell * (0.15 + slide * 0.85);
    const trailLength = cell * (0.8 + slide * 0.4);

    ctx.save();
    ctx.translate(exitX + dir.x * travel, exitY + dir.y * travel);
    ctx.rotate(Math.atan2(dir.y, dir.x));
    ctx.fillStyle = `rgba(216, 239, 123, ${trailAlpha})`;
    roundRectPath(-trailLength / 2, -cell * 0.34, trailLength, cell * 0.68, cell * 0.3);
    ctx.fill();
    ctx.restore();
  }

  function drawFood(now) {
    const food = game.food;
    const { cell, ox, oy } = view;
    const t = reduceMotion ? 0 : now / 300;
    const bob = reduceMotion ? 0 : Math.sin(t) * cell * 0.035;

    const cx = ox + (food.x + 0.5) * cell;
    const cy = oy + (food.y + 0.5) * cell;

    ctx.save();

    // Soft static halo.
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.455, 0, TAU);
    ctx.strokeStyle = 'rgba(228, 87, 61, 0.22)';
    ctx.lineWidth = Math.max(1.5, cell * 0.045);
    ctx.stroke();

    // Ground shadow.
    ctx.fillStyle = 'rgba(23, 58, 45, 0.16)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + cell * 0.33, cell * 0.225, cell * 0.075, 0, 0, TAU);
    ctx.fill();

    // The apple.
    const radius = cell * 0.27;
    const outline = Math.max(1.5, cell * 0.045);

    ctx.translate(cx, cy + bob);
    ctx.rotate(-0.08 + (reduceMotion ? 0 : Math.sin(t * 0.5) * 0.055));

    // Stem.
    ctx.strokeStyle = '#5b3a29';
    ctx.lineWidth = Math.max(1.6, cell * 0.06);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.78);
    ctx.quadraticCurveTo(cell * 0.02, -radius * 1.25, cell * 0.1, -radius * 1.36);
    ctx.stroke();

    // Leaf.
    ctx.save();
    ctx.translate(cell * 0.12, -radius * 1.3);
    ctx.rotate(-0.45);
    ctx.beginPath();
    ctx.ellipse(0, 0, cell * 0.12, cell * 0.06, 0, 0, TAU);
    ctx.fillStyle = '#6fa95a';
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = Math.max(1.2, cell * 0.032);
    ctx.stroke();
    ctx.restore();

    // Apple body.
    const gradient = ctx.createRadialGradient(
      -radius * 0.35, -radius * 0.38, radius * 0.08,
      0, 0, radius * 1.08,
    );
    gradient.addColorStop(0, '#ff9b7c');
    gradient.addColorStop(0.5, '#e96046');
    gradient.addColorStop(1, '#c94833');

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();

    // Shine.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.beginPath();
    ctx.ellipse(-radius * 0.36, -radius * 0.38, radius * 0.28, radius * 0.16, -0.65, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  function drawSnake() {
    const { cell, ox, oy } = view;
    const snake = game.snake;
    if (!snake.length) return;

    // Body path runs from the tail up to the neck (the head is drawn separately).
    // In Infinity mode the snake can cross an edge, so neighbouring segments that
    // are not grid neighbours start a new run instead of a long line across the board.
    const bodyRuns = [];
    let currentRun = [];
    for (let i = snake.length - 1; i >= 1; i -= 1) {
      const seg = snake[i];
      const previous = currentRun.length ? currentRun[currentRun.length - 1].grid : null;

      if (previous && Math.abs(previous.x - seg.x) + Math.abs(previous.y - seg.y) !== 1) {
        bodyRuns.push(currentRun);
        currentRun = [];
      }

      currentRun.push({
        grid: seg,
        x: ox + (seg.x + 0.5) * cell,
        y: oy + (seg.y + 0.5) * cell,
      });
    }
    if (currentRun.length) bodyRuns.push(currentRun);

    if (bodyRuns.length) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Soft ground shadow (whole body first, so seams overlap cleanly).
      ctx.fillStyle = 'rgba(23, 58, 45, 0.16)';
      ctx.strokeStyle = 'rgba(23, 58, 45, 0.16)';
      ctx.lineWidth = cell * 0.78;
      bodyRuns.forEach((run) => {
        tracePath(run, 0, cell * 0.11);
        ctx.stroke();
      });

      // Dark outline.
      ctx.fillStyle = COLORS.ink;
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = cell * 0.84;
      bodyRuns.forEach((run) => {
        tracePath(run);
        ctx.stroke();
      });

      // Gradient body.
      const bodyGradient = ctx.createLinearGradient(
        ox, oy,
        ox + cell * COLS, oy + cell * ROWS,
      );
      bodyGradient.addColorStop(0, '#4a9770');
      bodyGradient.addColorStop(0.55, '#347557');
      bodyGradient.addColorStop(1, '#286247');

      ctx.fillStyle = bodyGradient;
      ctx.strokeStyle = bodyGradient;
      ctx.lineWidth = cell * 0.68;
      bodyRuns.forEach((run) => {
        tracePath(run);
        ctx.stroke();
      });

      // Light stripe down the middle.
      ctx.strokeStyle = 'rgba(216, 239, 123, 0.24)';
      ctx.lineWidth = cell * 0.16;
      bodyRuns.forEach((run) => {
        tracePath(run);
        ctx.stroke();
      });

      ctx.restore();

      // Alternating scale dots.
      ctx.save();
      ctx.fillStyle = 'rgba(216, 239, 123, 0.8)';
      for (let i = 2; i < snake.length; i += 2) {
        const px = ox + (snake[i].x + 0.5) * cell;
        const py = oy + (snake[i].y + 0.5) * cell;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.2, cell * 0.058), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    drawHead();
  }

  function drawHead() {
    const { cell, ox, oy } = view;
    const head = game.snake[0];
    if (!head) return;

    let cx = ox + (head.x + 0.5) * cell;
    let cy = oy + (head.y + 0.5) * cell;
    const angle = Math.atan2(game.direction.y, game.direction.x);
    const dizzy = game.state === 'over' && !game.won;

    // In Infinity mode the new head slides in from behind the opposite wall
    // instead of appearing on its cell all at once.
    const fx = game.wrapFx;
    if (fx && !reduceMotion && fx.elapsed < fx.slideDuration
      && head.x === fx.enter.x && head.y === fx.enter.y) {
      const q = easeOutQuad(clamp(fx.elapsed / fx.slideDuration, 0, 1));
      cx -= fx.dir.x * cell * (1 - q) * 1.15;
      cy -= fx.dir.y * cell * (1 - q) * 1.15;
    }

    ctx.save();
    ctx.translate(cx, cy);

    // Ground shadow (kept unrotated).
    ctx.save();
    ctx.translate(cell * 0.03, cell * 0.1);
    ctx.fillStyle = 'rgba(23, 58, 45, 0.16)';
    roundRectPath(-cell * 0.46, -cell * 0.46, cell * 0.92, cell * 0.92, cell * 0.34);
    ctx.fill();
    ctx.restore();

    ctx.rotate(angle);

    // Outline.
    ctx.fillStyle = COLORS.ink;
    roundRectPath(-cell * 0.47, -cell * 0.47, cell * 0.94, cell * 0.94, cell * 0.35);
    ctx.fill();

    // Face.
    const face = ctx.createLinearGradient(-cell * 0.4, -cell * 0.4, cell * 0.4, cell * 0.4);
    face.addColorStop(0, '#55a47a');
    face.addColorStop(0.55, '#36805c');
    face.addColorStop(1, '#2b6a4e');

    ctx.fillStyle = face;
    roundRectPath(-cell * 0.39, -cell * 0.39, cell * 0.78, cell * 0.78, cell * 0.28);
    ctx.fill();

    // Forehead shine.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(-cell * 0.1, -cell * 0.24, cell * 0.16, cell * 0.065, -0.2, 0, TAU);
    ctx.fill();

    // Rosy cheeks.
    ctx.fillStyle = 'rgba(228, 87, 61, 0.3)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(-cell * 0.11, side * cell * 0.27, cell * 0.06, 0, TAU);
      ctx.fill();
    }

    // Eyes.
    const eyeX = cell * 0.13;
    const eyeGap = cell * 0.19;

    for (const side of [-1, 1]) {
      const ey = side * eyeGap;

      ctx.fillStyle = '#fff9ec';
      ctx.beginPath();
      ctx.arc(eyeX, ey, cell * 0.125, 0, TAU);
      ctx.fill();

      if (dizzy) {
        // X eyes for a bumped snake.
        const s = cell * 0.06;
        ctx.strokeStyle = '#122c22';
        ctx.lineWidth = Math.max(1.5, cell * 0.052);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(eyeX - s, ey - s);
        ctx.lineTo(eyeX + s, ey + s);
        ctx.moveTo(eyeX + s, ey - s);
        ctx.lineTo(eyeX - s, ey + s);
        ctx.stroke();
      } else {
        // Pupil + tiny glint.
        ctx.fillStyle = '#122c22';
        ctx.beginPath();
        ctx.arc(eyeX + cell * 0.04, ey, cell * 0.064, 0, TAU);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.arc(eyeX + cell * 0.018, ey - cell * 0.03, cell * 0.022, 0, TAU);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  function drawParticles() {
    if (!game.particles.length) return;

    const { cell, ox, oy } = view;

    for (const p of game.particles) {
      const lifeRatio = clamp(p.life / p.maxLife, 0, 1);
      const px = ox + p.x * cell;
      const py = oy + p.y * cell;
      const radius = Math.max(1, p.radius * cell * (0.45 + lifeRatio * 0.55));

      ctx.save();
      ctx.globalAlpha = Math.min(1, lifeRatio * 1.8);
      ctx.fillStyle = p.color;

      if (p.shape === 'square') {
        ctx.translate(px, py);
        ctx.rotate(p.spin + (1 - lifeRatio) * p.spinSpeed);
        ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
      } else {
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, TAU);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawPopups() {
    if (!game.popups.length) return;

    const { cell, ox, oy } = view;
    const fontFamily = '"Bricolage Grotesque", "Trebuchet MS", sans-serif';

    for (const pop of game.popups) {
      const progress = clamp(1 - pop.life / pop.maxLife, 0, 1);
      const fadeStart = 0.62;
      const alpha = progress > fadeStart
        ? Math.max(0, 1 - (progress - fadeStart) / (1 - fadeStart))
        : 1;
      const rise = easeOutCubic(Math.min(1, progress / 0.85)) * cell * 1.25;
      const px = ox + pop.x * cell;
      const py = oy + pop.y * cell - rise;
      const fontSize = Math.max(12, Math.round(cell * 0.58 * pop.scale));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontSize}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255, 249, 236, 0.95)';
      ctx.lineWidth = Math.max(3, cell * 0.15);
      ctx.strokeText(pop.text, px, py);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, px, py);
      ctx.restore();
    }
  }

  /* ============================================================
     Input
     ============================================================ */

  function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    const target = event.target instanceof Element ? event.target : null;
    const onButton = Boolean(target && target.closest('button'));

    const dirName = KEY_TO_DIR[event.code];
    if (dirName) {
      if (queueDirection(dirName)) {
        event.preventDefault();
      }
      return;
    }

    if (event.code === 'Space' || event.code === 'Enter') {
      // Let focused buttons activate natively (this also keeps them accessible).
      if (onButton) return;
      event.preventDefault();
      if (event.repeat) return;

      if (game.state === 'idle' || game.state === 'over') {
        startGame();
      } else {
        togglePause();
      }
      return;
    }

    if (event.code === 'KeyP' || event.code === 'Escape') {
      if (game.state === 'running' || game.state === 'paused') {
        event.preventDefault();
        if (!event.repeat) togglePause();
      }
    }
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (game.state !== 'running') return;

    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };

    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a nice-to-have.
    }

    focusBoard();
  }

  function onPointerMove(event) {
    if (!swipe || swipe.id !== event.pointerId) return;

    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;

    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD) return;

    if (Math.abs(dx) >= Math.abs(dy)) {
      queueDirection(dx > 0 ? 'right' : 'left');
    } else {
      queueDirection(dy > 0 ? 'down' : 'up');
    }

    // Re-anchor so a continuous drag can trace several turns.
    swipe.x = event.clientX;
    swipe.y = event.clientY;
  }

  function onPointerEnd(event) {
    if (swipe && swipe.id === event.pointerId) {
      swipe = null;
    }
  }

  overlayBtn.addEventListener('click', () => {
    if (game.state === 'idle' || game.state === 'over') {
      startGame();
    } else if (game.state === 'paused') {
      resumeGame();
    }
  });

  pauseBtn.addEventListener('click', togglePause);

  newBtn.addEventListener('click', () => {
    startGame();
  });

  soundBtn.addEventListener('click', (event) => {
    toggleSound();

    // After a pointer click, hand keyboard focus back to the game so Space/Enter
    // keep controlling the game instead of toggling sound again.
    if (event.detail > 0) {
      focusPrimaryControl();
    }
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', (event) => {
      setMode(btn.dataset.mode);

      // Like the sound button, a pointer click should hand focus back to the
      // primary control so Space keeps starting the game.
      if (event.detail > 0) {
        focusPrimaryControl();
      }
    });
  });

  dpadButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (queueDirection(btn.dataset.dir) && game.state === 'running') {
        focusBoard();
      }
    });
  });

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('lostpointercapture', onPointerEnd);

  window.addEventListener('keydown', onKeyDown);

  // Pause automatically if the player switches tabs or apps mid-game.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'running') {
      pauseGame({ silent: true, focus: false });
    }
  });

  window.addEventListener('blur', () => {
    if (game.state === 'running') {
      pauseGame({ silent: true, focus: false });
    }
  });

  /* ============================================================
     Boot
     ============================================================ */

  if ('ResizeObserver' in window) {
    const resizeObserver = new ResizeObserver(resizeCanvas);
    resizeObserver.observe(boardWrap);
  }
  window.addEventListener('resize', resizeCanvas);

  updateSoundButton();
  syncModeUI();
  resetRun();
  game.state = 'idle';
  syncControls();
  updateUI();
  resizeCanvas();
  showOverlay(true);

  lastTime = performance.now();
  window.requestAnimationFrame(frame);
})();
