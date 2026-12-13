// 生成虚构测试音频（16kHz 单声道 16bit WAV，1.2 秒 440Hz 正弦波），不含任何真实录音。
import { mkdir, writeFile } from 'node:fs/promises';

const sampleRate = 16000;
const seconds = 1.2;
const samples = Math.floor(sampleRate * seconds);
const data = Buffer.alloc(samples * 2);
for (let i = 0; i < samples; i += 1) {
  const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
  data.writeInt16LE(value, i * 2);
}
const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(1, 22);
header.writeUInt32LE(sampleRate, 24);
header.writeUInt32LE(sampleRate * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(data.length, 40);
await mkdir('e2e/fixtures/audio', { recursive: true });
await writeFile('e2e/fixtures/audio/sample.wav', Buffer.concat([header, data]));
process.stdout.write(`sample.wav ${44 + data.length} bytes\n`);
