# Velocity Studio Pro — Entrega 1

Abra `index.html` no navegador (Chrome/Edge/Safari). Para testar no celular, sirva a pasta na rede local:

    python3 -m http.server 8080      # e abra http://IP-DO-PC:8080 no celular

(As fontes vêm do Google Fonts, então é preciso internet.)

## Estrutura
    index.html                 estrutura completa do estúdio (desktop + celular)
    css/design-system.css      tokens Obsidian, componentes, miniaturas de efeitos/textos/LUTs/transições
    css/studio-layout.css      grid, painéis, timeline multi-track, bottom-sheets no celular
    js/core/state.js           estado central, undo/redo, keyframes, velocity, snapping, IndexedDB + autosave
    js/ui-shell.js             liga o HTML ao estado (abas, inspetor, importação, atalhos)
    js/shaders/  js/modules/   (vazias) recebem as Entregas 2, 3 e 4

## Já funciona
Importar mídia (salva no navegador), projetos (novo/abrir/duplicar/arquivo .vsp), autosave, undo/redo,
inspetor com sliders/keyframes/rodas de cor, aplicar efeito/LUT/transição/velocity/texto ao estado,
dividir/aparar/duplicar/excluir/congelar/inverter clipes, snapping, estimativa de exportação.

## Vem nas próximas entregas
2: WebGL + shaders + LUT .cube | 3: texto, curvas Bézier/velocity, áudio e beat sync | 4: timeline interativa, exportação, app.js
