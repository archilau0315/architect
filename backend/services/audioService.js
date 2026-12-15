/**
 * 配乐生成：本地合成环境音乐 WAV（无外部依赖、免 Key）
 * 支持 calm / warm / modern 三种氛围
 */
const crypto = require('crypto');
const db = require('../db');
const { saveBuffer } = require('./studioAssets');

const MOODS = {
  calm: { bpm: 60, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67]] },
  warm: { bpm: 72, chords: [[53, 57, 60], [48, 52, 55], [55, 59, 62], [57, 60, 64]] },
  modern: { bpm: 80, chords: [[62, 65, 69, 72], [58, 62, 65, 69], [55, 58, 62, 65], [57, 62, 64, 67]] }
};

const SAMPLE_RATE = 22050;

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function buildWav({ mood = 'calm', duration = 15 } = {}) {
  const config = MOODS[mood] || MOODS.calm;
  const seconds = Math.max(5, Math.min(60, Number(duration) || 15));
  const totalSamples = Math.floor(SAMPLE_RATE * seconds);
  const samples = new Float32Array(totalSamples);
  const chordSeconds = (60 / config.bpm) * 4;
  const progressions = Math.max(1, Math.ceil(seconds / chordSeconds));

  for (let p = 0; p < progressions; p += 1) {
    const chord = config.chords[p % config.chords.length];
    const start = Math.floor(p * chordSeconds * SAMPLE_RATE);
    const end = Math.min(totalSamples, Math.floor((p + 1) * chordSeconds * SAMPLE_RATE));
    for (let i = start; i < end; i += 1) {
      const t = (i - start) / SAMPLE_RATE;
      const local = Math.min(t / 0.8, 1, Math.max(0, (end - i) / (SAMPLE_RATE * 0.8)));
      const pad = chord.reduce((sum, midi) => sum + Math.sin(2 * Math.PI * midiToFreq(midi) * t), 0);
      samples[i] += pad * 0.05 * local * (0.85 + 0.15 * Math.sin(2 * Math.PI * 0.15 * t));
    }
  }

  const buffer = Buffer.alloc(44 + totalSamples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + totalSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(totalSamples * 2, 40);
  for (let i = 0; i < totalSamples; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return buffer;
}

async function generateAudio(userId, { mood = 'calm', duration = 15, prompt = '', projectId = null } = {}) {
  const moodKey = MOODS[mood] ? mood : 'calm';
  const seconds = Math.max(5, Math.min(60, Number(duration) || 15));
  const jobId = crypto.randomUUID();
  try {
    await db.query(
      "INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, created_at, started_at) VALUES (?, ?, 'media', 'media', 'audio', 'running', 20, ?, NOW(), NOW())",
      [jobId, userId, JSON.stringify({ mood: moodKey, duration: seconds, prompt }).slice(0, 2000)]
    );
  } catch {
    /* 日志失败忽略 */
  }

  try {
    const buffer = buildWav({ mood: moodKey, duration: seconds });
    const url = saveBuffer(buffer, `audio-${moodKey}-${Date.now()}.wav`);
    const title = `配乐 · ${moodKey} · ${seconds}s`;
    try {
      if (projectId) {
        await db.query(
          'INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, ?, ?, ?, ?)',
          [userId, projectId, url, 'audio', (prompt || title).slice(0, 2000), 'local-synth']
        );
      }
    } catch {
      /* 入库失败不阻断返回 */
    }
    try {
      await db.query("UPDATE kbit_jobs SET status = 'succeeded', progress = 100, output_json = ?, finished_at = NOW() WHERE job_id = ?", [JSON.stringify({ audio: url, mood: moodKey, duration: seconds }), jobId]);
    } catch {
      /* ignore */
    }
    return { url, provider: 'local-synth', model: 'ambient-synth', mood: moodKey, duration: seconds, prompt: prompt || title };
  } catch (err) {
    try {
      await db.query("UPDATE kbit_jobs SET status = 'failed', progress = 100, error_message = ?, finished_at = NOW() WHERE job_id = ?", [String(err.message || '音频生成失败').slice(0, 500), jobId]);
    } catch {
      /* ignore */
    }
    throw Object.assign(new Error(err.message || '音频生成失败'), { code: 'AUDIO_FAILED' });
  }
}

module.exports = { generateAudio, MOODS };
