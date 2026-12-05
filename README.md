# Velocity Studio Pro

Editor de vídeo web, mobile-first e em português, para edits de futebol e vídeos de YouTube. O projeto é estático e não precisa de build nem de dependências externas.

## Abrir o editor

Sirva a pasta do projeto e acesse `http://localhost:8000`:

```bash
python3 -m http.server 8000
```

Também é possível abrir `index.html` diretamente. Para publicar, basta hospedar a raiz do repositório em qualquer serviço estático.

## Recursos

- Timeline multitrilha com seleção, snap, dividir/aparar, duplicar, desfazer/refazer e autosave no navegador.
- Preview composto em WebGL2, com fallback 2D, efeitos, modos de mistura, transições, camadas de ajuste e LUTs `.cube`.
- Texto com presets, gradientes/textura, fonte própria, animações por letra ou palavra e importação de legendas SRT/VTT.
- Curvas de velocidade editáveis, presets, preservação de tom no preview, equalizador, medidores estéreo, detecção de batidas e cortes sincronizados.
- Transformação de posição, escala e rotação com controles no player e ajustes do inspetor.
- Exportação offline para MP4 H.264/AAC via WebCodecs com muxer MP4 próprio; MediaRecorder WebM é usado quando WebCodecs não estiver disponível. A exportação oferece 720p, 1080p, 1440p e 4K, 24/30/60/120 fps, bitrate, áudio, mistura entre quadros, progresso e cancelamento.
- Projetos `.vsp`, importação e reconexão de mídia, projetos locais e atalhos de teclado.

## Estrutura

```text
index.html                    marcação do estúdio e modais
css/design-system.css         tokens e componentes
css/studio-layout.css         layout desktop e mobile
js/core/state.js              estado, histórico, mídia, autosave e API de edição
js/core/webgl-engine.js       composição WebGL2 e shaders de efeito
js/shaders/effects-library.js presets e parâmetros de efeitos/transições
js/modules/preview.js         preview WebGL2 e fallback 2D
js/modules/text-engine.js     animações, fontes e texto por letra/palavra
js/modules/speed-keyframes.js editor da curva de velocidade
js/modules/audio-engine.js    Web Audio, FFT, EQ, marcadores e medidores
js/modules/exporter.js        render offline e mux MP4/WebM
js/app.js                     handles de transformação no player
js/ui-shell.js                controles da interface e integração com Store
```

## Exportação

O navegador precisa oferecer os codecs H.264 e AAC do WebCodecs para exportar MP4. O app verifica o suporte na hora; se ele não estiver disponível, exporta WebM com MediaRecorder. Para edições longas ou em 4K, o tempo de renderização e o uso de memória dependem do aparelho.

## Gerar mídia de teste

Com FFmpeg instalado, gere um vídeo de padrão de cor para testar importação, timeline, efeitos e exportação:

```bash
ffmpeg -f lavfi -i testsrc2=size=320x180:rate=30 -t 3 -pix_fmt yuv420p -c:v libx264 testsrc2.mp4
```
