// Isolate an untrusted PDF page or pinned narrative in a disposable, time-limited worker.
const { workerData, parentPort } = require('node:worker_threads');
const { PDFiumLibrary } = require('@hyzyla/pdfium');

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
      let figure = null;
      for (const object of page.objects()) {
        if (object.type !== 'image') continue;
        const image = await object.render({ render: 'bitmap' });
        // On this digest-pinned PDF the other five objects are strips/icons <=146px high.
        if (image.height <= 146) continue;
        if (figure || image.width * image.height > 2100000) throw Error('Unexpected image');
        figure = image;
      }
      if (Boolean(figure) !== (i >= 1 && i <= 4)) throw Error('Unexpected figure layout');
      pages.push({ text, figure });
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
