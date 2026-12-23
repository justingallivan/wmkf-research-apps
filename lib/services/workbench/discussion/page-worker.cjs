// Isolate an untrusted PDF page or combined PDF in a disposable, time-limited worker.
const { workerData, parentPort } = require('node:worker_threads');
const { PDFiumLibrary } = require('@hyzyla/pdfium');

async function render() {
  const lib = await PDFiumLibrary.init();
  const doc = await lib.loadDocument(workerData.buffer);
  const count = doc.getPageCount();
  if (workerData.page === 'narrative') {
    if (count < 1 || count > 100) throw Error('Page limit');
    // Compress each page before moving on so a long bibliography never
    // accumulates a full document of RGBA bitmaps in memory.
    const sharp = require('sharp');
    // Leave room for Dataverse context, page labels and JSON framing.
    let remaining = 3000000;
    const pages = [];
    for (let i = 0; i < count; i++) {
      const page = doc.getPage(i);
      const text = page.getText();
      if (text.length > 12000) throw Error('Narrative text limit');
      const { originalWidth: w, originalHeight: h } = page.getOriginalSize();
      if (!(w >= 10 && h >= 10 && w <= 5000 && h <= 5000 && w / h <= 2))
        throw Error('Page dimensions');
      // PDFium floors the source dimensions before applying the scale.
      const { data, width, height } = await page.render({
        scale: (1200 + 0.000001) / Math.floor(h),
        colorSpace: 'RGBA',
        render: 'bitmap',
      });
      if (height !== 1200 || !width || data.length !== width * height * 4) throw Error('Incomplete page');
      const bitmap = sharp(data, { raw: { width, height, channels: 4 } });
      const target = (remaining - 100000) / (count - i) - Buffer.byteLength(text);
      let image;
      for (const quality of [70, 55, 40]) {
        image = (await bitmap.jpeg({ quality }).toBuffer()).toString('base64');
        if (image.length <= target) break;
      }
      remaining -= image.length + Buffer.byteLength(text);
      if (remaining < 0) {
        parentPort.postMessage({ tooLarge: true });
        return;
      }
      pages.push({ text, image });
      page.close();
    }
    parentPort.postMessage({ pages });
    return;
  }
  if (count > 100 || workerData.page > count) throw Error('Page limit');
  const page = doc.getPage(workerData.page - 1);
  const { originalWidth: w, originalHeight: h } = page.getOriginalSize();
  if (!(w >= 10 && h >= 10 && w <= 5000 && h <= 5000)) throw Error('Page dimensions');
  const { data, width, height } = await page.render({
    scale: Math.min(2, 1600 / Math.max(w, h)),
    colorSpace: 'RGBA',
    render: 'bitmap',
  });
  const text = page.getText();
  parentPort.postMessage({
    data,
    width,
    height,
    count,
    text: text.slice(0, 12000),
    truncated: text.length > 12000,
  });
}
render().catch(() => parentPort.postMessage(null));
