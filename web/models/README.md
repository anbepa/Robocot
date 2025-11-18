# Modelos

Coloca aquí el modelo YOLO convertido a ONNX para ejecutar de forma offline.

Sugerencia: `yolov8n.onnx` (≈12 MB)
- Descargar: `wget https://github.com/ultralytics/assets/releases/download/v0.0.0/yolov8n.onnx -O yolov8n.onnx`
- Ubicar el archivo en esta carpeta: `web/models/yolov8n.onnx`

Si necesitas CoreML/TFLite para móvil, mantén estas variantes en sus respectivas apps nativas; la app web usará el ONNX.
