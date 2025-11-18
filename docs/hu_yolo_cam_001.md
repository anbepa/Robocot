# HU_YOLO_CAM_001 – Detección y conteo en tiempo real (Android/iOS/Web)

## Objetivo
Implementar una vista de cámara que inicie automáticamente, ejecute detección de objetos con YOLO on-device (sin internet) y muestre cajas, etiquetas y conteo por categoría en tiempo real (≥25 FPS) en Android 11+/iOS 15+ y un cliente web responsive offline-first.

## Alcance y criterios de aceptación (resumen)
- **CA1/CA8/CA10**: cámara trasera inicia en la pantalla principal con permisos gestionados; soporta Android 11+/iOS 15+; se muestran detecciones si superan umbral (0.5 por defecto).
- **CA2/CA3**: modelo YOLO (v8n/YOLO-NAS pequeño) cargado en ONNX/TFLite (Android), CoreML (iOS) y ONNX en web (onnxruntime-web); inferencia continua para overlay de bounding boxes + labels.
- **CA4/CA5/RT6**: estructura en memoria mantiene conteo por clase y total; panel overlay se actualiza por frame o cada ~200 ms.
- **CA6/RT4**: procesar ≥25 FPS; permitir bajar resolución/ratio de inferencias si la latencia >40 ms.
- **CA7**: funcionamiento 100% offline, sin llamadas de red.
- **CA9/RT7**: umbrales de confianza/IoU configurables y persistentes (SharedPreferences/UserDefaults/web localStorage).
- **RT8/RT10**: manejo de permisos y errores con mensajes claros; registrar eventos de carga de modelo, cámara e inferencia.

## Implementación web responsive (offline-first)
Ubicación: `web/`

### Características clave
- **Responsive**: layout grid que se adapta a desktop/tablet/móvil (panels reordenados y controles fluidos).
- **Cámara**: `getUserMedia` solicita cámara trasera (si existe) y muestra preview; banner de error si falla (CA1).
- **Inferencia ONNX**: `onnxruntime-web` (WASM). Archivo `web/libs/ort.min.js` debe reemplazarse por la librería real para uso offline. El modelo se carga desde `web/models/yolov8n.onnx` (CA2, CA7).
- **Preprocesado**: resize a 640x640, normalización `[0,1]`, formato NCHW.
- **Postprocesado**: parseo de salida YOLOv8 (`1x84x8400`), NMS en JS, escalado de cajas al tamaño del canvas.
- **Overlay y panel**: canvas superpuesto para cajas/etiquetas; panel lateral con conteo por clase y métricas de FPS/IPS/total en vivo (CA3–CA5).
- **Umbrales**: sliders para `confidence` e `IoU`; valores se reflejan inmediatamente y pueden persistirse vía `localStorage` si se desea (CA9).
- **Rendimiento**: loop a ~25 inferencias/s (umbral 40 ms) con cálculo de FPS promedio; uso de WASM EP (CA6).
- **Offline**: todos los assets deben estar almacenados localmente (`ort.min.js` + `yolov8n.onnx`) para cumplir CA7.

### Cómo ejecutar la versión web
1. Descargar dependencias offline:
   - Reemplazar `web/libs/ort.min.js` por la versión real de onnxruntime-web (`npm i onnxruntime-web` y copiar `dist/ort.min.js`).
   - Descargar el modelo: `wget https://github.com/ultralytics/assets/releases/download/v0.0.0/yolov8n.onnx -O web/models/yolov8n.onnx`.
2. Servir la carpeta `web` con cualquier servidor estático (por ejemplo `python -m http.server 8080` desde la raíz del repo) y abrir `http://localhost:8080/web/`.
3. Conceder permisos de cámara cuando el navegador lo solicite.

### Estructura de archivos relevante
- `web/index.html`: layout responsive, controles de umbrales, panel de conteo y métricas.
- `web/styles.css`: tema oscuro responsive (grid adaptable, banners, tarjetas de métricas).
- `web/app.js`: lógica de cámara, carga de modelo ONNX, pre/postproceso, NMS, overlay de cajas y panel de conteo.
- `web/libs/ort.min.js`: placeholder; debe sustituirse por la librería real para ejecutar offline.
- `web/models/yolov8n.onnx`: modelo esperado (no versionado).

## Arquitectura móvil (alto nivel)
### Android (Kotlin + CameraX + ONNX Runtime Mobile)
1. **Permisos**: solicitar `Manifest.permission.CAMERA` al entrar a la pantalla. Si se niega, mostrar banner de error y botón para reintentar/ir a ajustes.
2. **Cámara**: `PreviewView` + `ImageAnalysis` (YUV_420_888). Configurar a 720p para estabilidad; permitir 1080p si el dispositivo lo soporta manteniendo ≥25 FPS.
3. **Preprocesamiento**: convertir YUV → RGB, redimensionar a `640x640`, normalizar a `[0,1]`, reordenar a `NCHW` y empaquetar en tensor `Float32`.
4. **Inferencia**: hilo de background con `OrtSession.run()` usando el modelo YOLOv8n (≤30 MB) compilado para ORT Mobile. Aplicar thresholds configurables (`confidence`, `iou`).
5. **Postprocesado**: NMS en CPU (o EP si disponible); construir `Detection` {bbox, label, score}.
6. **Tracking (opcional)**: ByteTrack sobre las detecciones para estabilidad visual.
7. **Conteo**: `Map<String, Int>` actualizado por frame; derivar total general.
8. **UI**: `CanvasOverlay` para cajas/labels; `Composable`/`View` lateral o inferior para panel resumen actualizado cada ~200 ms (usar `StateFlow`).

### iOS (Swift + AVFoundation + CoreML)
1. **Permisos**: `NSCameraUsageDescription` y solicitud en `AVCaptureDevice.requestAccess`.
2. **Cámara**: `AVCaptureSession` con `AVCaptureVideoDataOutput` a 720p/1080p.
3. **Preprocesamiento**: usar `VNImageRequestHandler` o buffer → `CIImage` → `CVPixelBuffer` redimensionado a `640x640`, normalización `[0,1]`.
4. **Inferencia**: modelo YOLO CoreML (Precision Float16 si cabe) ejecutado en background queue; preferir `MLComputeUnits.all` para usar Neural Engine.
5. **Postprocesado**: NMS + generación de `Detection` structs.
6. **Tracking (opcional)**: ByteTrack/DeepSORT con IDs persistentes.
7. **Conteo**: `Dictionary<String, Int>` + total.
8. **UI**: `CALayer`/`SwiftUI` overlay para cajas/labels y panel de conteo actualizado en el `MainActor`.

## Validaciones y pruebas sugeridas
- **Smoke**: cámara abre y muestra preview (CA1).
- **Modelo**: carga correcta de ONNX/CoreML y primer inferencia (CA2).
- **Funcional**: cajas + labels visibles para objetos comunes; conteo por clase y total se actualiza (CA3–CA5).
- **Performance**: medir FPS con distintos tamaños de entrada; ajustar si <25 FPS (CA6).
- **Offline**: modo avión; verificar detección sigue activa (CA7).
- **Configuración**: cambiar umbrales y validar efecto inmediato + persistencia tras relanzar app (CA9).
- **Compatibilidad**: probar en Android 11/14, iOS 15/17 y navegadores modernos móviles/desktop.
