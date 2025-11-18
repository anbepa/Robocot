const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const modalTitle = document.getElementById('modalTitle');
const modalMessage = document.getElementById('modalMessage');
const retryBtn = document.getElementById('retry');
const playerScoreEl = document.getElementById('playerScore');
const aiScoreEl = document.getElementById('aiScore');
const pingEl = document.getElementById('ping');
const keyInput = document.getElementById('apikey');
const saveKeyBtn = document.getElementById('saveKey');
const keyError = document.getElementById('keyError');
const fullscreenBtn = document.getElementById('fullscreen');
const touchArea = document.getElementById('touchArea');
const dpad = document.querySelector('.dpad');

const directions = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 }
};

const state = {
  running: false,
  gridSize: 22,
  cell: 16,
  player: [],
  ai: [],
  playerDir: 'right',
  aiDir: 'left',
  food: { x: 10, y: 10 },
  lastTime: 0,
  tickMs: 170,
  accum: 0,
  pendingPlayerDir: 'right',
  geminiKey: '',
  aiLatency: null
};

function resizeCanvas() {
  const wrapper = document.querySelector('.canvas-wrapper');
  const size = wrapper.clientWidth;
  canvas.width = size * devicePixelRatio;
  canvas.height = size * devicePixelRatio;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;

  const small = window.innerWidth < 500;
  state.gridSize = small ? 16 : 22;
  state.cell = Math.floor((size * devicePixelRatio) / state.gridSize);
}

function randomCell() {
  return {
    x: Math.floor(Math.random() * state.gridSize),
    y: Math.floor(Math.random() * state.gridSize)
  };
}

function cellsOccupied() {
  const set = new Set();
  [...state.player, ...state.ai].forEach(({ x, y }) => set.add(`${x},${y}`));
  return set;
}

function spawnFood() {
  const occupied = cellsOccupied();
  let spot = randomCell();
  while (occupied.has(`${spot.x},${spot.y}`)) {
    spot = randomCell();
  }
  state.food = spot;
}

function resetSnakes() {
  state.player = [
    { x: 3, y: state.gridSize - 4 },
    { x: 2, y: state.gridSize - 4 },
    { x: 1, y: state.gridSize - 4 }
  ];
  state.ai = [
    { x: state.gridSize - 4, y: 3 },
    { x: state.gridSize - 3, y: 3 },
    { x: state.gridSize - 2, y: 3 }
  ];
  state.playerDir = 'right';
  state.aiDir = 'left';
  state.pendingPlayerDir = 'right';
  state.accum = 0;
  state.lastTime = performance.now();
  spawnFood();
  overlay.hidden = true;
}

function drawCell(x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x * state.cell, y * state.cell, state.cell, state.cell);
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(devicePixelRatio, devicePixelRatio);

  // Grid background
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 0; x < state.gridSize; x++) {
    for (let y = 0; y < state.gridSize; y++) {
      ctx.fillRect(x * state.cell, y * state.cell, state.cell - 1, state.cell - 1);
    }
  }

  ctx.fillStyle = '#ffcd4d';
  ctx.fillRect(state.food.x * state.cell, state.food.y * state.cell, state.cell, state.cell);

  state.player.forEach((c, i) => drawCell(c.x, c.y, i === 0 ? '#5be9a8' : 'rgba(91,233,168,0.85)'));
  state.ai.forEach((c, i) => drawCell(c.x, c.y, i === 0 ? '#4da3ff' : 'rgba(77,163,255,0.85)'));

  ctx.restore();
}

function setPlayerDirection(dir) {
  if (!directions[dir]) return;
  const opposite = {
    up: 'down',
    down: 'up',
    left: 'right',
    right: 'left'
  };
  if (opposite[dir] === state.playerDir) return; // prevent 180°
  state.pendingPlayerDir = dir;
}

function vibrate(ms = 25) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

function handleSwipe(start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
  const horizontal = Math.abs(dx) > Math.abs(dy);
  if (horizontal) {
    setPlayerDirection(dx > 0 ? 'right' : 'left');
  } else {
    setPlayerDirection(dy > 0 ? 'down' : 'up');
  }
}

function handleKeyValidation() {
  const value = keyInput.value.trim();
  const isValid = /^AIza[0-9A-Za-z_\-]{10,}$/.test(value);
  if (!isValid) {
    keyError.textContent = 'API KEY inválida';
    state.geminiKey = '';
    return;
  }
  keyError.textContent = '';
  state.geminiKey = value;
  startGame();
}

function showOverlay(title, message) {
  modalTitle.textContent = title;
  modalMessage.textContent = message;
  overlay.hidden = false;
}

function updateScores() {
  playerScoreEl.textContent = Math.max(0, state.player.length - 3);
  aiScoreEl.textContent = Math.max(0, state.ai.length - 3);
}

function collisionAt(position, ignoreTail = null) {
  const hitWall =
    position.x < 0 ||
    position.y < 0 ||
    position.x >= state.gridSize ||
    position.y >= state.gridSize;
  if (hitWall) return true;

  const bodyOccupied = [...state.player, ...state.ai].some((seg, idx) => {
    if (ignoreTail !== null && idx === ignoreTail) return false;
    return seg.x === position.x && seg.y === position.y;
  });
  return bodyOccupied;
}

function moveSnake(snake, dir, grow = false) {
  const vector = directions[dir];
  const head = snake[0];
  const newHead = { x: head.x + vector.x, y: head.y + vector.y };
  snake.unshift(newHead);
  if (!grow) snake.pop();
  return newHead;
}

function safeDirections(snake) {
  return Object.keys(directions).filter((dir) => {
    const vector = directions[dir];
    const target = { x: snake[0].x + vector.x, y: snake[0].y + vector.y };
    const hitsWall =
      target.x < 0 || target.y < 0 || target.x >= state.gridSize || target.y >= state.gridSize;
    const hitsBody = [...state.player, ...state.ai].some(({ x, y }) => x === target.x && y === target.y);
    return !hitsWall && !hitsBody;
  });
}

function fallbackAiDirection() {
  const options = safeDirections(state.ai);
  if (options.length === 0) return state.aiDir;
  const food = state.food;
  options.sort((a, b) => {
    const va = directions[a];
    const vb = directions[b];
    const aDist = Math.abs(state.ai[0].x + va.x - food.x) + Math.abs(state.ai[0].y + va.y - food.y);
    const bDist = Math.abs(state.ai[0].x + vb.x - food.x) + Math.abs(state.ai[0].y + vb.y - food.y);
    return aDist - bDist;
  });
  return options[0];
}

async function requestGeminiDirection() {
  if (!state.geminiKey) return fallbackAiDirection();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 300);
  const start = performance.now();

  const gameState = {
    gridSize: state.gridSize,
    food: state.food,
    player: { body: state.player, direction: state.playerDir },
    ai: { body: state.ai, direction: state.aiDir },
    obstacles: [...state.player.slice(1), ...state.ai.slice(1)]
  };
  const prompt = `Eres una IA que controla una serpiente en Snake. El jugador está en un celular así que tus decisiones deben ser rápidas (<300ms).\nResponde solo: up, down, left o right.\n\nEvita morir. Acércate a la comida. Bloquea al jugador si es seguro.\n\nEstado del juego:\n${JSON.stringify(gameState)}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent?key=${state.geminiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: controller.signal
      }
    );
    clearTimeout(timeout);
    state.aiLatency = Math.round(performance.now() - start);
    pingEl.textContent = `${state.aiLatency} ms`;

    if (!res.ok) throw new Error('Respuesta inválida');
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim()?.toLowerCase();
    if (!directions[text]) return fallbackAiDirection();
    const safe = safeDirections(state.ai);
    return safe.includes(text) ? text : fallbackAiDirection();
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === 'AbortError') {
      pingEl.textContent = '300ms+';
    } else {
      pingEl.textContent = 'fallback';
    }
    state.aiLatency = null;
    return fallbackAiDirection();
  }
}

function checkCollisions(playerNext, aiNext) {
  const playerHitsWall = collisionAt(playerNext);
  const aiHitsWall = collisionAt(aiNext);
  const playerHitsAi = state.ai.some((seg) => seg.x === playerNext.x && seg.y === playerNext.y);
  const aiHitsPlayer = state.player.some((seg) => seg.x === aiNext.x && seg.y === aiNext.y);
  const playerHitsSelf = state.player.some((seg, idx) => idx !== 0 && seg.x === playerNext.x && seg.y === playerNext.y);
  const aiHitsSelf = state.ai.some((seg, idx) => idx !== 0 && seg.x === aiNext.x && seg.y === aiNext.y);
  const headOn = playerNext.x === aiNext.x && playerNext.y === aiNext.y;

  if (headOn || playerHitsWall || playerHitsSelf || playerHitsAi) {
    return { result: 'lose', reason: headOn ? 'Choque frontal' : 'Colisión' };
  }
  if (aiHitsWall || aiHitsSelf || aiHitsPlayer) {
    return { result: 'win', reason: 'La IA colisionó' };
  }
  return { result: 'continue' };
}

async function tick() {
  state.playerDir = state.pendingPlayerDir;
  const aiDir = await requestGeminiDirection();
  state.aiDir = aiDir;

  const playerNext = {
    x: state.player[0].x + directions[state.playerDir].x,
    y: state.player[0].y + directions[state.playerDir].y
  };
  const aiNext = {
    x: state.ai[0].x + directions[aiDir].x,
    y: state.ai[0].y + directions[aiDir].y
  };

  const collisions = checkCollisions(playerNext, aiNext);
  if (collisions.result === 'lose') {
    vibrate(40);
    showOverlay('Game Over', `${collisions.reason}. Toca reintentar.`);
    state.running = false;
    return;
  }
  if (collisions.result === 'win') {
    vibrate(40);
    showOverlay('¡Victoria!', collisions.reason);
    state.running = false;
    return;
  }

  const playerEats = playerNext.x === state.food.x && playerNext.y === state.food.y;
  const aiEats = aiNext.x === state.food.x && aiNext.y === state.food.y;

  moveSnake(state.player, state.playerDir, playerEats);
  moveSnake(state.ai, aiDir, aiEats);

  if (playerEats || aiEats) {
    spawnFood();
    updateScores();
    vibrate(20);
  }
}

async function loop(timestamp) {
  if (!state.running) return;
  const delta = timestamp - state.lastTime;
  state.lastTime = timestamp;
  state.accum += delta;

  if (state.accum >= state.tickMs) {
    state.accum = 0;
    await tick();
  }

  render();
  requestAnimationFrame(loop);
}

function startGame() {
  resizeCanvas();
  resetSnakes();
  updateScores();
  state.running = true;
  state.lastTime = performance.now();
  requestAnimationFrame(loop);
}

function restart() {
  if (!state.geminiKey) {
    keyError.textContent = 'API KEY inválida';
    showOverlay('API KEY requerida', 'Ingresa una API Key válida para jugar.');
    return;
  }
  showOverlay('Reiniciando', 'Nueva partida lista.');
  overlay.hidden = true;
  startGame();
}

// Event bindings
window.addEventListener('resize', () => {
  resizeCanvas();
  render();
});

retryBtn.addEventListener('click', restart);
saveKeyBtn.addEventListener('click', handleKeyValidation);
keyInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleKeyValidation();
});

dpad.addEventListener('click', (e) => {
  const dir = e.target.getAttribute('data-dir');
  if (dir) setPlayerDirection(dir);
});

document.addEventListener('keydown', (e) => {
  const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  if (map[e.key]) setPlayerDirection(map[e.key]);
});

let touchStart = null;
const touchableElements = [canvas, touchArea];
touchableElements.forEach((el) => {
  el.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    touchStart = { x: t.clientX, y: t.clientY, time: performance.now() };
  });
  el.addEventListener('touchmove', (e) => {
    e.preventDefault();
  }, { passive: false });
  el.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    const end = { x: t.clientX, y: t.clientY, time: performance.now() };
    handleSwipe(touchStart, end);
    touchStart = null;
  });
});

fullscreenBtn.addEventListener('click', async () => {
  const root = document.documentElement;
  if (!document.fullscreenElement) {
    await root.requestFullscreen();
  } else {
    await document.exitFullscreen();
  }
});

// Initial paint
resizeCanvas();
render();
showOverlay('API KEY requerida', 'Valida tu API KEY de Gemini para empezar.');
