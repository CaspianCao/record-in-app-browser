import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, copyFile, open, rm } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

export async function recordTab(cdp, outputPath, {
  seconds = 60,
  maxWidth = 1920,
  maxHeight = 1080,
  frameRate = 30,
  audio = false,
} = {}) {
  if (!isAbsolute(outputPath) || !outputPath.toLowerCase().endsWith('.mp4')) {
    throw new Error('Use an absolute output path ending in .mp4.');
  }
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds * 1000 > 2 ** 31 - 1) {
    throw new Error('Use a positive duration that fits in a Node timer.');
  }
  await access(dirname(outputPath));
  const outputExists = await access(outputPath).then(() => true, (error) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  if (outputExists) throw new Error(`Output already exists: ${outputPath}`);

  const temporaryPath = `${outputPath}.${randomUUID()}.part`;
  const start = await cdp.send('Page.startScreenRecording', {
    audio, maxWidth, maxHeight, frameRate,
  }, { timeoutMs: 7000 });

  const startedAt = performance.now();
  await delay(seconds * 1000);
  const captureWallSeconds = (performance.now() - startedAt) / 1000;

  let stream = start.stream;
  let stopTimedOut = false;
  try {
    const stop = await cdp.send('Page.stopScreenRecording', {}, { timeoutMs: 8000 });
    stream = stop.stream ?? stream;
  } catch (error) {
    if (!stream || !String(error).includes('Timed out running CDP command')) throw error;
    stopTimedOut = true;
  }
  if (!stream) throw new Error('The browser returned no recording stream.');

  let bytes = 0;
  let streamCloseError;
  try {
    const file = await open(temporaryPath, 'wx');
    try {
      bytes = await writeMp4(cdp, stream, file);
    } finally {
      await file.close();
    }
    await copyFile(temporaryPath, outputPath, constants.COPYFILE_EXCL);
  } finally {
    try {
      await cdp.send('IO.close', { handle: stream }, { timeoutMs: 5000 });
    } catch (error) {
      streamCloseError = String(error);
    }
    await rm(temporaryPath, { force: true });
  }
  return { outputPath, bytes, captureWallSeconds, stopTimedOut, streamCloseError };
}

async function writeMp4(cdp, stream, file) {
  let bytes = 0;
  while (true) {
    const chunk = await cdp.send('IO.read', {
      handle: stream, size: 262144,
    }, { timeoutMs: 5000 });
    if (chunk.data) {
      if (!chunk.base64Encoded) throw new Error('Expected a binary video stream.');
      const buffer = Buffer.from(chunk.data, 'base64');
      if (bytes === 0 && buffer.toString('ascii', 4, 8) !== 'ftyp') {
        throw new Error('The browser did not return an MP4 stream.');
      }
      await file.writeFile(buffer);
      bytes += buffer.length;
    } else if (!chunk.eof) {
      throw new Error('The browser returned an empty chunk before end of stream.');
    }
    if (chunk.eof) break;
  }
  if (bytes === 0) throw new Error('The recording stream is empty.');
  return bytes;
}
