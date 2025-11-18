const video = document.getElementById('camera');
const canvas = document.getElementById('overlay');
const ctx = canvas.getContext('2d');
const countsList = document.getElementById('counts');
const logsEl = document.getElementById('logs');
const fpsEl = document.getElementById('fps');
const ipsEl = document.getElementById('ips');
const totalEl = document.getElementById('total');
const statusMessage = document.getElementById('status-message');
const cameraStatus = document.getElementById('camera-status');
const modelStatus = document.getElementById('model-status');
const inferenceStatus = document.getElementById('inference-status');
const confidenceInput = document.getElementById('confidence');
const iouInput = document.getElementById('iou');
const confidenceValue = document.getElementById('confidence-value');
const iouValue = document.getElementById('iou-value');
const reloadBtn = document.getElementById('reload-model');
const clearLogsBtn = document.getElementById('clear-logs');
const cameraError = document.getElementById('camera-error');
const modelError = document.getElementById('model-error');

const inputSize = 640;
const classNames = [
  'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light',
  'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow',
  'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee',
  'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard',
  'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich',
  'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed',
  'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'oven',
  'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush'
];

let session = null;
let lastInference = 0;
let inferenceCount = 0;
let fpsSamples = [];
let countsByClass = new Map();

function setBadge(el, text, state = 'muted') {
  el.textContent = text;
  el.dataset.state = state;
}

function log(message) {
  const time = new Date().toLocaleTimeString();
  logsEl.textContent = `[${time}] ${message}\n${logsEl.textContent}`;
}

function updateThresholdDisplays() {
  confidenceValue.textContent = Number(confidenceInput.value).toFixed(2);
  iouValue.textContent = Number(iouInput.value).toFixed(2);
}

async function setupCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    resizeCanvas();
    cameraError.classList.add('hidden');
    setBadge(cameraStatus, 'Cámara lista', 'success');
    log('Cámara iniciada correctamente.');
  } catch (err) {
    cameraError.classList.remove('hidden');
    setBadge(cameraStatus, 'Cámara no disponible', 'error');
    log(`Error cámara: ${err.message}`);
  }
}

function resizeCanvas() {
  const rect = video.getBoundingClientRect();
  canvas.width = rect.width;
  canvas.height = rect.height;
}

function getWorkingCanvas() {
  if (typeof OffscreenCanvas === 'function') {
    return new OffscreenCanvas(inputSize, inputSize);
  }
  const elementCanvas = document.createElement('canvas');
  elementCanvas.width = inputSize;
  elementCanvas.height = inputSize;
  return elementCanvas;
}

async function loadModel() {
  if (!window.ort || !window.ort.InferenceSession) {
    modelError.classList.remove('hidden');
    setBadge(modelStatus, 'ORT no encontrado', 'warning');
    log('No se encontró ort.min.js. Descarga la librería para funcionar offline.');
    return;
  }

  try {
    session = await ort.InferenceSession.create('models/yolov8n.onnx', {
      executionProviders: ['wasm'],
    });
    modelError.classList.add('hidden');
    setBadge(modelStatus, 'Modelo YOLO cargado', 'success');
    log('Modelo YOLO cargado.');
  } catch (err) {
    modelError.classList.remove('hidden');
    setBadge(modelStatus, 'Error al cargar modelo', 'error');
    log(`Error al cargar modelo: ${err.message}`);
  }
}

function preprocess() {
  if (!video.videoWidth || !video.videoHeight) return null;
  const offscreen = getWorkingCanvas();
  const offCtx = offscreen.getContext('2d');
  offCtx.drawImage(video, 0, 0, inputSize, inputSize);
  const imageData = offCtx.getImageData(0, 0, inputSize, inputSize);
  const { data } = imageData;
  const tensor = new Float32Array(inputSize * inputSize * 3);
  for (let i = 0; i < data.length; i += 4) {
    const idx = i / 4;
    tensor[idx] = data[i] / 255.0;
    tensor[idx + inputSize * inputSize] = data[i + 1] / 255.0;
    tensor[idx + 2 * inputSize * inputSize] = data[i + 2] / 255.0;
  }
  return new ort.Tensor('float32', tensor, [1, 3, inputSize, inputSize]);
}

function iou(boxA, boxB) {
  const xA = Math.max(boxA[0], boxB[0]);
  const yA = Math.max(boxA[1], boxB[1]);
  const xB = Math.min(boxA[2], boxB[2]);
  const yB = Math.min(boxA[3], boxB[3]);
  const interArea = Math.max(0, xB - xA) * Math.max(0, yB - yA);
  const boxAArea = Math.max(0, boxA[2] - boxA[0]) * Math.max(0, boxA[3] - boxA[1]);
  const boxBArea = Math.max(0, boxB[2] - boxB[0]) * Math.max(0, boxB[3] - boxB[1]);
  const union = boxAArea + boxBArea - interArea;
  return union === 0 ? 0 : interArea / union;
}

function nms(detections, iouThreshold) {
  detections.sort((a, b) => b.score - a.score);
  const result = [];
  while (detections.length) {
    const det = detections.shift();
    result.push(det);
    detections = detections.filter((d) => iou(det.bbox, d.bbox) < iouThreshold);
  }
  return result;
}

function scaleBox(box) {
  const [x1, y1, x2, y2] = box;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const cw = canvas.width;
  const ch = canvas.height;
  const scaleX = cw / vw;
  const scaleY = ch / vh;
  return [x1 * scaleX, y1 * scaleY, x2 * scaleX, y2 * scaleY];
}

function parseDetections(tensor, confThreshold, iouThreshold) {
  const detections = [];
  const data = tensor.data;
  const numBoxes = data.length / 84;
  for (let i = 0; i < numBoxes; i++) {
    const offset = i * 84;
    const x = data[offset];
    const y = data[offset + 1];
    const w = data[offset + 2];
    const h = data[offset + 3];
    let maxScore = 0;
    let classId = -1;
    for (let j = 4; j < 84; j++) {
      const score = data[offset + j];
      if (score > maxScore) {
        maxScore = score;
        classId = j - 4;
      }
    }
    if (maxScore >= confThreshold) {
      const x1 = x - w / 2;
      const y1 = y - h / 2;
      const x2 = x + w / 2;
      const y2 = y + h / 2;
      detections.push({
        bbox: [x1, y1, x2, y2],
        label: classNames[classId] || `cls_${classId}`,
        score: maxScore,
      });
    }
  }
  return nms(detections, iouThreshold);
}

function drawDetections(detections) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineWidth = 2;
  ctx.font = '14px Inter, system-ui, sans-serif';

  detections.forEach(({ bbox, label, score }) => {
    const [x1, y1, x2, y2] = scaleBox(bbox);
    const width = x2 - x1;
    const height = y2 - y1;
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.9)';
    ctx.fillStyle = 'rgba(74, 222, 128, 0.2)';
    ctx.fillRect(x1, y1, width, height);
    ctx.strokeRect(x1, y1, width, height);
    ctx.fillStyle = '#0b1222';
    ctx.fillRect(x1, y1 - 22, ctx.measureText(label).width + 60, 22);
    ctx.fillStyle = '#4ade80';
    ctx.fillText(`${label} ${(score * 100).toFixed(1)}%`, x1 + 6, y1 - 6);
  });
}

function updateCounts(detections) {
  countsByClass = new Map();
  detections.forEach(({ label }) => {
    countsByClass.set(label, (countsByClass.get(label) || 0) + 1);
  });
  countsList.innerHTML = '';
  const items = Array.from(countsByClass.entries()).sort((a, b) => b[1] - a[1]);
  if (!items.length) {
    const li = document.createElement('li');
    li.classList.add('empty');
    li.textContent = 'Sin detecciones todavía. Acerca un objeto o baja el umbral.';
    countsList.appendChild(li);
    totalEl.textContent = '0';
    return;
  }
  items.forEach(([label, count]) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${label}</span><span>${count}</span>`;
    countsList.appendChild(li);
  });
  totalEl.textContent = detections.length;
}

function updateStatusMessage(detections) {
  if (!detections.length) {
    statusMessage.textContent = 'Todo listo. Mueve la cámara o ajusta la confianza para ver detecciones.';
    statusMessage.dataset.state = 'muted';
    setBadge(inferenceStatus, 'Inferencias: sin objetos visibles', 'muted');
    return;
  }
  const topDetection = detections[0];
  const classCount = countsByClass.get(topDetection.label) || 1;
  const confidence = (topDetection.score * 100).toFixed(1);
  const plural = classCount > 1 ? `${classCount} ${topDetection.label}s` : `1 ${topDetection.label}`;
  statusMessage.textContent = `¡Detectando ${plural}! Confianza destacada: ${confidence}%`;
  statusMessage.dataset.state = 'success';
  setBadge(inferenceStatus, `Inferencias: ${detections.length} objs • ${confidence}% ${topDetection.label}`, 'success');
}

function updateMetrics(delta) {
  const fps = 1000 / delta;
  fpsSamples.push(fps);
  if (fpsSamples.length > 30) fpsSamples.shift();
  const fpsAvg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
  fpsEl.textContent = fpsAvg.toFixed(1);
  ipsEl.textContent = inferenceCount.toFixed(0);
}

async function runInference() {
  if (!session || video.readyState < 2) return;
  const start = performance.now();
  const input = preprocess();
  if (!input) return;
  const feeds = { images: input };
  const results = await session.run(feeds);
  const output = results[session.outputNames[0]];
  const detections = parseDetections(output, Number(confidenceInput.value), Number(iouInput.value));
  drawDetections(detections);
  updateCounts(detections);
  updateStatusMessage(detections);
  inferenceCount += 1;
  const end = performance.now();
  updateMetrics(end - start);
  if (inferenceCount === 1 && detections.length) {
    setBadge(inferenceStatus, 'Inferencias: fluyen en vivo', 'success');
  }
}

function loop(timestamp) {
  const delta = timestamp - lastInference;
  if (delta > 40) { // ~25 inferencias/segundo
    lastInference = timestamp;
    runInference().catch((err) => {
      setBadge(inferenceStatus, 'Inferencia falló', 'error');
      log(`Inferencia falló: ${err.message}`);
    });
  }
  requestAnimationFrame(loop);
}

reloadBtn.addEventListener('click', () => {
  log('Recargando modelo...');
  loadModel();
});

clearLogsBtn.addEventListener('click', () => {
  logsEl.textContent = '';
  log('Registro limpiado.');
});

confidenceInput.addEventListener('input', updateThresholdDisplays);
iouInput.addEventListener('input', updateThresholdDisplays);
window.addEventListener('resize', resizeCanvas);

(async function init() {
  updateThresholdDisplays();
  await setupCamera();
  await loadModel();
  requestAnimationFrame(loop);
})();
