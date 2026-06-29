/**
 * Опции композита вида карты.
 */
export type CompositeOptions = {
  /** Фон, заливается ПОД слоями (для jpeg / прозрачных зазоров тайлов). `undefined` и `''` — не заливать. */
  background?: string;
};

/**
 * Композитит canvas'ы ОДНОГО viewport карты в офскрин-canvas заданного размера.
 *
 * Берёт только `.ol-layer canvas` внутри переданного `viewport` (а не из всего
 * документа), применяя per-canvas `opacity` родителя и матрицу `style.transform`
 * по образцу официального примера экспорта OpenLayers. Размер результата всегда
 * равен `[width, height]`; high-DPR backing слоёв ужимается в него через матрицу.
 */
export function compositeViewport(
  viewport: HTMLElement,
  [width, height]: [number, number],
  opts: CompositeOptions = {},
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d')!;

  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, width, height);
  }

  const canvases = viewport.querySelectorAll<HTMLCanvasElement>(
    '.ol-layer canvas, canvas.ol-layer',
  );
  canvases.forEach((canvas) => {
    if (canvas.width === 0 || canvas.height === 0) return;
    const parent = canvas.parentNode as HTMLElement | null;

    const opacity = parent?.style.opacity || canvas.style.opacity;
    ctx.globalAlpha = opacity === '' ? 1 : Number(opacity);

    const transform = canvas.style.transform;
    const match = transform ? transform.match(/^matrix\(([^)]+)\)$/) : null;
    const matrix = match
      ? match[1].split(',').map(Number)
      : [
          (parseFloat(canvas.style.width) || canvas.width) / canvas.width,
          0,
          0,
          (parseFloat(canvas.style.height) || canvas.height) / canvas.height,
          0,
          0,
        ];
    ctx.setTransform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);

    const bgColor = parent?.style.backgroundColor;
    if (bgColor) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(canvas, 0, 0);
  });

  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}
