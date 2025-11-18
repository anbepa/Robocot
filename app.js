const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const modalTitle = document.getElementById('modalTitle');
const modalMessage = document.getElementById('modalMessage');
const retryBtn = document.getElementById('retry');
const playerScoreEl = document.getElementById('playerScore');
const aiScoreEl = document.getElementById('aiScore');
const speedEl = document.getElementById('speed');
const fullscreenBtn = document.getElementById('fullscreen');
const touchArea = document.getElementById('touchArea');
const dpad = document.querySelector('.dpad');
const algoSelect = document.getElementById('algo');
const episodeEl = document.getElementById('episode');
const explorationEl = document.getElementById('exploration');
const avgRewardEl = document.getElementById('avgReward');
const resetModelBtn = document.getElementById('resetModel');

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
  tickMs: 120,
  accum: 0,
  pendingPlayerDir: 'right',
  episode: 0,
  fpsSamples: [],
  lastFrameTime: performance.now(),
  rl: {
    algorithm: 'ppo',
    featureSize: 12,
    gamma: 0.96,
    learningRate: 0.005,
    epsilon: 0.2,
    entropy: 0.01,
    epsilonDecay: 0.995,
    minEpsilon: 0.05,
    actorWeights: null,
    actorBias: null,
    criticWeights: null,
    criticBias: 0,
    buffer: [],
    rewardsWindow: []
  }
};

function initWeights() {
  const { featureSize } = state.rl;
  state.rl.actorWeights = Array.from({ length: 4 }, () =>
    Array.from({ length: featureSize }, () => (Math.random() - 0.5) * 0.2)
  );
  state.rl.actorBias = Array.from({ length: 4 }, () => 0);
  state.rl.criticWeights = Array.from({ length: featureSize }, () => (Math.random() - 0.5) * 0.2);
  state.rl.criticBias = 0;
}

function saveModel() {
  const payload = {
    actorWeights: state.rl.actorWeights,
    actorBias: state.rl.actorBias,
    criticWeights: state.rl.criticWeights,
    criticBias: state.rl.criticBias,
    epsilon: state.rl.epsilon
  };
  localStorage.setItem('snake-rl-model', JSON.stringify(payload));
}

function loadModel() {
  const saved = localStorage.getItem('snake-rl-model');
  if (!saved) {
    initWeights();
    return;
  }
  try {
    const data = JSON.parse(saved);
    state.rl.actorWeights = data.actorWeights;
    state.rl.actorBias = data.actorBias;
    state.rl.criticWeights = data.criticWeights;
    state.rl.criticBias = data.criticBias;
    state.rl.epsilon = data.epsilon ?? state.rl.epsilon;
  } catch (err) {
    console.warn('Fallo al cargar modelo, reiniciando', err);
    initWeights();
  }
}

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
  if (opposite[dir] === state.playerDir) return;
  state.pendingPlayerDir = dir;
}

function vibrate(ms = 25) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

function handleSwipe(start, end) {
  if (!start || !end) return;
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

function computeFeatures() {
  const head = state.ai[0];
  const playerHead = state.player[0];
  const food = state.food;
  const dangerUp = collisionAt({ x: head.x, y: head.y - 1 });
  const dangerDown = collisionAt({ x: head.x, y: head.y + 1 });
  const dangerLeft = collisionAt({ x: head.x - 1, y: head.y });
  const dangerRight = collisionAt({ x: head.x + 1, y: head.y });

  return [
    head.x / state.gridSize,
    head.y / state.gridSize,
    food.x / state.gridSize,
    food.y / state.gridSize,
    playerHead.x / state.gridSize,
    playerHead.y / state.gridSize,
    dangerUp ? 1 : 0,
    dangerDown ? 1 : 0,
    dangerLeft ? 1 : 0,
    dangerRight ? 1 : 0,
    Math.cos(Object.keys(directions).indexOf(state.aiDir) * Math.PI * 0.5),
    Math.sin(Object.keys(directions).indexOf(state.aiDir) * Math.PI * 0.5)
  ];
}

function softmax(logits) {
  const max = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

function policy(features) {
  const logits = state.rl.actorWeights.map((weights, idx) => {
    const dot = weights.reduce((acc, w, i) => acc + w * features[i], 0) + state.rl.actorBias[idx];
    return dot;
  });
  const probs = softmax(logits);
  let best = probs
    .map((p, i) => ({ p, dir: Object.keys(directions)[i] }))
    .sort((a, b) => b.p - a.p);
  const random = Math.random();
  if (random < state.rl.epsilon) {
    best = best.sort(() => Math.random() - 0.5);
  }
  const chosen = best[0];
  const logProb = Math.log(chosen.p + 1e-9);
  const value = features.reduce((acc, f, i) => acc + f * state.rl.criticWeights[i], state.rl.criticBias);
  const entropy = -probs.reduce((acc, p) => acc + p * Math.log(p + 1e-9), 0);
  return { action: chosen.dir, logProb, value, entropy };
}

function rewardShaping(aiNext, playerNext, invalidMove) {
  const foodDistBefore = Math.abs(state.ai[0].x - state.food.x) + Math.abs(state.ai[0].y - state.food.y);
  const foodDistAfter = Math.abs(aiNext.x - state.food.x) + Math.abs(aiNext.y - state.food.y);
  let reward = 0.1; // stay alive
  if (invalidMove) reward -= 2;
  if (foodDistAfter < foodDistBefore) reward += 1;
  if (foodDistAfter > foodDistBefore) reward -= 1;
  if (aiNext.x === state.food.x && aiNext.y === state.food.y) reward += 10;
  if (playerNext && playerNext.x === state.food.x && playerNext.y === state.food.y) reward -= 3;
  return reward;
}

function updateRL(done) {
  if (!done) return;
  const buffer = state.rl.buffer;
  if (buffer.length === 0) return;
  const { gamma, learningRate, algorithm } = state.rl;

  let nextReturn = 0;
  for (let i = buffer.length - 1; i >= 0; i--) {
    const step = buffer[i];
    nextReturn = step.reward + gamma * nextReturn * (step.done ? 0 : 1);
    step.return = nextReturn;
    step.advantage = step.return - step.value;
  }

  buffer.forEach((step) => {
    const lr = learningRate;
    state.rl.criticWeights = state.rl.criticWeights.map((w, idx) => w + lr * step.advantage * step.features[idx]);
    state.rl.criticBias += lr * step.advantage;

    const probs = softmax(
      state.rl.actorWeights.map((weights, idx) =>
        weights.reduce((acc, w, i) => acc + w * step.features[i], 0) + state.rl.actorBias[idx]
      )
    );
    const currentProb = probs[step.actionIdx];
    let ratio = Math.exp(Math.log(currentProb + 1e-9) - step.logProb);
    if (algorithm === 'ppo') {
      ratio = Math.min(Math.max(ratio, 1 - state.rl.epsilon), 1 + state.rl.epsilon);
    }
    const advantage = step.advantage;
    const actorGradient = ratio * advantage + state.rl.entropy * step.entropy;
    state.rl.actorWeights[step.actionIdx] = state.rl.actorWeights[step.actionIdx].map(
      (w, idx) => w + lr * actorGradient * step.features[idx]
    );
    state.rl.actorBias[step.actionIdx] += lr * actorGradient;
  });

  state.rl.epsilon = Math.max(state.rl.minEpsilon, state.rl.epsilon * state.rl.epsilonDecay);
  state.rl.rewardsWindow.push(buffer.reduce((acc, s) => acc + s.reward, 0));
  if (state.rl.rewardsWindow.length > 30) state.rl.rewardsWindow.shift();
  saveModel();
  state.rl.buffer = [];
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

function actionIndex(dir) {
  return Object.keys(directions).indexOf(dir);
}

async function tick() {
  state.playerDir = state.pendingPlayerDir;
  const features = computeFeatures();
  const { action, logProb, value, entropy } = policy(features);

  let chosenDir = action;
  let invalidMove = false;
  const allowed = safeDirections(state.ai);
  if (!allowed.includes(chosenDir) && allowed.length > 0) {
    invalidMove = true;
    chosenDir = allowed[0];
  }
  state.aiDir = chosenDir;

  const playerNext = {
    x: state.player[0].x + directions[state.playerDir].x,
    y: state.player[0].y + directions[state.playerDir].y
  };
  const aiNext = {
    x: state.ai[0].x + directions[chosenDir].x,
    y: state.ai[0].y + directions[chosenDir].y
  };

  const collisions = checkCollisions(playerNext, aiNext);
  let reward = rewardShaping(aiNext, playerNext, invalidMove);

  if (collisions.result === 'lose') {
    reward -= 50;
  }
  if (collisions.result === 'win') {
    reward += 20;
  }

  const playerEats = playerNext.x === state.food.x && playerNext.y === state.food.y;
  const aiEats = aiNext.x === state.food.x && aiNext.y === state.food.y;
  if (aiEats) reward += 10;
  if (playerEats) reward -= 5;

  const done = collisions.result !== 'continue';

  state.rl.buffer.push({
    features: [...features],
    actionIdx: actionIndex(action),
    reward,
    logProb,
    value,
    entropy,
    done
  });

  moveSnake(state.player, state.playerDir, playerEats);
  moveSnake(state.ai, chosenDir, aiEats);

  if (playerEats || aiEats) {
    spawnFood();
    updateScores();
    vibrate(20);
  }

  if (collisions.result === 'lose') {
    vibrate(40);
    showOverlay('Game Over', `${collisions.reason}. Toca reintentar.`);
    state.running = false;
  }
  if (collisions.result === 'win') {
    vibrate(40);
    showOverlay('¡Victoria!', collisions.reason);
    state.running = false;
  }

  if (!state.running) {
    updateRL(true);
    state.episode += 1;
    episodeEl.textContent = state.episode;
    updateHUD();
    return;
  }
}

function loop(timestamp) {
  if (!state.running) return;
  const delta = timestamp - state.lastTime;
  const frameDelta = timestamp - state.lastFrameTime;
  state.lastTime = timestamp;
  state.accum += delta;
  state.lastFrameTime = timestamp;
  state.fpsSamples.push(1000 / Math.max(frameDelta, 1));
  if (state.fpsSamples.length > 30) state.fpsSamples.shift();
  const avgFps = Math.round(state.fpsSamples.reduce((a, b) => a + b, 0) / state.fpsSamples.length);
  speedEl.textContent = avgFps;

  if (state.accum >= state.tickMs) {
    state.accum = 0;
    tick();
  }

  render();
  requestAnimationFrame(loop);
}

function startGame() {
  resizeCanvas();
  resetSnakes();
  state.rl.buffer = [];
  updateScores();
  state.running = true;
  state.lastTime = performance.now();
  requestAnimationFrame(loop);
}

function restart() {
  overlay.hidden = true;
  startGame();
}

function resetModel() {
  initWeights();
  state.rl.epsilon = 0.2;
  state.rl.rewardsWindow = [];
  state.episode = 0;
  state.rl.buffer = [];
  saveModel();
  episodeEl.textContent = '0';
  avgRewardEl.textContent = '0';
}

function updateHUD() {
  explorationEl.textContent = `${Math.round(state.rl.epsilon * 100)}%`;
  const avg =
    state.rl.rewardsWindow.length === 0
      ? 0
      : (state.rl.rewardsWindow.reduce((a, b) => a + b, 0) / state.rl.rewardsWindow.length).toFixed(2);
  avgRewardEl.textContent = avg;
}

// Event bindings
window.addEventListener('resize', () => {
  resizeCanvas();
  render();
});

retryBtn.addEventListener('click', restart);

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
  el.addEventListener(
    'touchstart',
    (e) => {
      const t = e.changedTouches[0];
      touchStart = { x: t.clientX, y: t.clientY, time: performance.now() };
    },
    { passive: true }
  );
  el.addEventListener(
    'touchmove',
    (e) => {
      e.preventDefault();
    },
    { passive: false }
  );
  el.addEventListener(
    'touchend',
    (e) => {
      const t = e.changedTouches[0];
      const end = { x: t.clientX, y: t.clientY, time: performance.now() };
      handleSwipe(touchStart, end);
      touchStart = null;
    },
    { passive: true }
  );
});

fullscreenBtn.addEventListener('click', async () => {
  const root = document.documentElement;
  if (!document.fullscreenElement) {
    await root.requestFullscreen();
  } else {
    await document.exitFullscreen();
  }
});

algoSelect.addEventListener('change', (e) => {
  state.rl.algorithm = e.target.value;
});

resetModelBtn.addEventListener('click', resetModel);

function bootstrap() {
  loadModel();
  updateHUD();
  resizeCanvas();
  render();
  startGame();
}

setInterval(updateHUD, 500);

bootstrap();
