// Isolate an untrusted PDF page or pinned narrative in a disposable, time-limited worker.
const { workerData, parentPort } = require('node:worker_threads');
const { PDFiumLibrary } = require('@hyzyla/pdfium');

// Vertical bounds in PDF points from the top of the digest-pinned letter pages.
// Composite the page first: axes, LUMO and the scale bar include separate objects.
const figureBounds = [null, [309, 521], [575, 688], [368, 483], [500, 638], null];

async function compositeFigure(page, [start, end]) {
  const { originalWidth, originalHeight } = page.getOriginalSize();
  if (originalWidth !== 612 || originalHeight !== 792) throw Error('Unexpected pilot dimensions');
  const scale = 3;
  const { data, width } = await page.render({ scale, colorSpace: 'RGBA', render: 'bitmap' });
  const top = start * scale;
  const bottom = end * scale;
  return { width, height: bottom - top, data: data.slice(top * width * 4, bottom * width * 4) };
}

async function render() {
  const lib = await PDFiumLibrary.init();
  const doc = await lib.loadDocument(workerData.buffer);
  const count = doc.getPageCount();
  if (workerData.page === 'narrative') {
    if (count !== 6) throw Error('Unexpected narrative');
    const pages = [];
    for (let i = 0; i < count; i++) {
      const page = doc.getPage(i);
      const text = page.getText();
      if (!text.trim() || text.length > 12000) throw Error('Incomplete narrative');
      if (workerData.fullHeight) {
        const { originalWidth, originalHeight } = page.getOriginalSize();
        if (originalWidth !== 612 || originalHeight !== 792) throw Error('Unexpected dimensions');
        const figure = await page.render({ scale: (workerData.fullHeight + 0.000001) / 792, colorSpace: 'RGBA', render: 'bitmap' });
        pages.push({ text, figure });
        page.close();
        continue;
      }
      let found = false;
      for (const object of page.objects()) {
        if (object.type !== 'image') continue;
        const image = await object.render({ render: 'bitmap' });
        // On this digest-pinned PDF the other five objects are strips/icons <=146px high.
        if (image.height <= 146) continue;
        if (found || image.width * image.height > 2100000) throw Error('Unexpected image');
        found = true;
      }
      if (found !== Boolean(figureBounds[i])) throw Error('Unexpected figure layout');
      pages.push({ text, figure: found ? await compositeFigure(page, figureBounds[i]) : null });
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
