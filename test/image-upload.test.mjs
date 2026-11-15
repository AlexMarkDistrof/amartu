import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { normalizeImage, scanImage } from '../server/image-upload.mjs';
import { MAX_IMAGE_BYTES } from '../src/lib/image-formats.js';
import { startTestScanner } from './clamd-fixture.mjs';

function source(width = 44, height = 30) {
  return sharp({ create: { width, height, channels: 3, background: '#bf5236' } });
}

test('only static JPEG, PNG and WebP are decoded, re-encoded and stripped of metadata', async () => {
  for (const format of ['png', 'jpeg', 'webp']) {
    const input = await source().withMetadata().toFormat(format).toBuffer();
    const normalized = await normalizeImage(input, `image/${format}`, (raw) =>
      assert.equal(raw, input),
    );
    const metadata = await sharp(normalized.data).metadata();
    assert.equal(normalized.mimeType, `image/${format}`);
    assert.equal(metadata.format, format);
    assert.deepEqual([normalized.width, normalized.height], [44, 30]);
    assert.ok(!metadata.exif && !metadata.xmp && !metadata.iptc && !metadata.icc);
  }
  const wide = await normalizeImage(
    await source(2800, 1000).png().toBuffer(),
    'image/png',
    () => {},
  );
  assert.deepEqual([wide.width, wide.height], [2048, 731]);
});

test('uploads reject MIME mismatches, SVG, trailing PNG bytes, invalid data and dimension limits', async () => {
  const png = await source().png().toBuffer();
  const stop = () => assert.fail('format must be screened before antivirus');
  for (const [data, type] of [
    [png, 'image/jpeg'],
    [Buffer.from('<svg/>'), 'image/svg+xml'],
    [Buffer.concat([png, Buffer.from('extra')]), 'image/png'],
    [png.subarray(0, png.length - 2), 'image/png'],
  ]) {
    await assert.rejects(normalizeImage(data, type, stop), { status: 415 });
  }
  const jpeg = await source().jpeg().toBuffer();
  const secondFrame = await sharp({
    create: { width: 44, height: 30, channels: 3, background: '#0000ff' },
  })
    .png()
    .toBuffer();
  const animated = await sharp([png, secondFrame], { join: { animated: true } })
    .webp({ delay: [30, 30] })
    .toBuffer();
  await assert.rejects(normalizeImage(animated, 'image/webp', stop), { status: 415 });
  await assert.rejects(
    normalizeImage(jpeg.subarray(0, 24), 'image/jpeg', () => {}),
    { status: 415 },
  );
  await assert.rejects(normalizeImage(Buffer.alloc(MAX_IMAGE_BYTES + 1), 'image/png', stop), {
    status: 413,
  });
  for (const [width, height] of [
    [4097, 10],
    [4000, 3001],
  ]) {
    const large = await source(width, height).png().toBuffer();
    await assert.rejects(
      normalizeImage(large, 'image/png', () => {}),
      { status: 413 },
    );
  }
});

test('antivirus requires an explicit clean reply and fails closed', async () => {
  const hostBefore = process.env.AMARTU_CLAMD_HOST;
  const portBefore = process.env.AMARTU_CLAMD_PORT;
  const server = await startTestScanner(
    (bytes) =>
      ({
        clean: 'stream: OK\0',
        blocked: 'stream: TestFile FOUND\0',
        error: 'stream: Scan error ERROR\0',
      })[bytes.toString()],
  );
  try {
    process.env.AMARTU_CLAMD_HOST = '127.0.0.1';
    process.env.AMARTU_CLAMD_PORT = String(server.address().port);
    await scanImage(Buffer.from('clean'));
    await assert.rejects(scanImage(Buffer.from('blocked')), { status: 422 });
    await assert.rejects(scanImage(Buffer.from('error')), { status: 503 });
    await assert.rejects(scanImage(Buffer.from('disconnect')), { status: 503 });
    delete process.env.AMARTU_CLAMD_HOST;
    assert.throws(() => scanImage(Buffer.from('clean')), { status: 503 });
  } finally {
    if (hostBefore === undefined) delete process.env.AMARTU_CLAMD_HOST;
    else process.env.AMARTU_CLAMD_HOST = hostBefore;
    if (portBefore === undefined) delete process.env.AMARTU_CLAMD_PORT;
    else process.env.AMARTU_CLAMD_PORT = portBefore;
    await new Promise((resolve) => server.close(resolve));
  }
});
