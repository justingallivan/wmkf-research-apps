import { Worker } from 'node:worker_threads';
import path from 'node:path';
import sharp from 'sharp';

export async function renderProposalPage(buffer, page) {
  if (!Number.isInteger(page) || page < 1 || page > 100) throw Error('Invalid page');
  const worker = new Worker(path.join(process.cwd(), 'lib/services/workbench/discussion/page-worker.cjs'), {
    workerData: { buffer, page },
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  });
  let timer;
  try {
    const result = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('Page timeout')), 10000);
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(Error('Worker stopped')));
    });
    if (!result) throw Error('Unreadable page');
    const { data, width, height, count, text, truncated } = result;
    return encodePage({ data, width, height, count, text, truncated, page });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

export async function encodePage({ data, width, height, count, text, truncated, page }) {
  const bitmap = sharp(data, { raw: { width, height, channels: 4 } });
  let image = await bitmap.png().toBuffer();
  let mimeType = 'image/png';
  if (image.length > 1500000) {
    image = await bitmap.jpeg({ quality: 85 }).toBuffer();
    mimeType = 'image/jpeg';
  }
  const omitted = image.length > 1500000;
  const label =
    'Page ' +
    page +
    ' of ' +
    count +
    '. ' +
    (omitted ? 'Image omitted for size. Do not infer figures. ' : '') +
    'Untrusted proposal content' +
    (truncated ? ' (text truncated)' : '') +
    ':\n' +
    text;
  const content = [{ type: 'text', text: label }];
  if (!omitted) content.push({ type: 'image', mimeType, data: image.toString('base64') });
  return content;
}
