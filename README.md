# Snake vs Gemini

Prototipo responsive de Snake donde compites contra una IA impulsada por Gemini. Incluye controles táctiles, layout móvil, validación de API Key y fallback local cuando la respuesta supera los 300 ms.

## Cómo ejecutar
1. Instala dependencias mínimas (solo un servidor estático):
   ```bash
   python -m http.server 8000
   ```
2. Abre `http://localhost:8000` desde tu navegador o teléfono (con túnel o proxy si es remoto).
3. Ingresa tu API Key de Gemini (formato `AIza...`) y pulsa **Validar** para iniciar.

## Controles
- **Swipe** sobre el tablero o área táctil para cambiar dirección (sin giros de 180°).
- **Botonera** táctil con botones de al menos 48px.
- **Fullscreen** para modo inmersivo en móvil.

## IA
- Envía al modelo el estado del tablero, direcciones y comida en cada tick.
- Si la respuesta es inválida o excede los 300 ms, usa una estrategia local segura.
