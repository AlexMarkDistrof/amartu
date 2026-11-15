export type FramePdfPage = {
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
  rgb: Blob;
};

export async function compressPagePixels(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Не удалось подготовить страницу PDF.');
  try {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const rgb = new Uint8Array(canvas.width * canvas.height * 3);
    for (let source = 0, target = 0; source < data.length; source += 4, target += 3) {
      rgb[target] = data[source];
      rgb[target + 1] = data[source + 1];
      rgb[target + 2] = data[source + 2];
    }
    const stream = new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Response(stream).blob();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function writeFramePdf(pages: FramePdfPage[]) {
  // #ENG Static PDF structure. Frame titles and board data enter only as rendered pixels.
  // #RU Структура PDF статична. Названия и данные доски попадают в файл только через отрисовку.
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const offsets = [0];
  let size = 0;

  function append(part: string | Blob) {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    parts.push(bytes);
    size += bytes instanceof Blob ? bytes.size : bytes.byteLength;
  }

  function object(id: number, dictionary: string, stream?: Blob) {
    offsets[id] = size;
    append(`${id} 0 obj\n<< ${dictionary}${stream ? ` /Length ${stream.size}` : ''} >>\n`);
    if (stream) {
      append('stream\n');
      append(stream);
      append('\nendstream\n');
    }
    append('endobj\n');
  }

  append('%PDF-1.4\n%âãÏÓ\n');
  object(1, '/Type /Catalog /Pages 2 0 R');
  const pageIds = pages.map((_, index) => 3 + index * 3);
  object(
    2,
    `/Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}]`,
  );
  pages.forEach((page, index) => {
    const pageId = pageIds[index];
    const imageId = pageId + 1;
    const contentsId = pageId + 2;
    // #ENG 96 canvas pixels per inch and 72 PDF points per inch.
    // #RU В одном дюйме 96 пикселей холста и 72 пункта PDF.
    const width = (page.width * 0.75).toFixed(4);
    const height = (page.height * 0.75).toFixed(4);
    object(
      pageId,
      `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Frame ${imageId} 0 R >> >> /Contents ${contentsId} 0 R`,
    );
    object(
      imageId,
      `/Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /FlateDecode`,
      page.rgb,
    );
    object(contentsId, '', new Blob([`q\n${width} 0 0 ${height} 0 0 cm\n/Frame Do\nQ\n`]));
  });
  const xref = size;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, '0')} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
