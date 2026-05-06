// 语音录音工具：mp3 16kHz 单声道，用于阿里云录音文件识别极速版
const MAX_DURATION_MS = 60_000; // 60s

let recorder: WechatMiniprogram.RecorderManager | null = null;
let isRecording = false;
let stopResolver: ((tempPath: string | null) => void) | null = null;
let stopRejecter: ((err: Error) => void) | null = null;

function getRecorder(): WechatMiniprogram.RecorderManager {
  if (recorder) return recorder;
  recorder = wx.getRecorderManager();
  recorder.onStop((res) => {
    isRecording = false;
    const r = stopResolver; stopResolver = null; stopRejecter = null;
    if (r) r(res.tempFilePath || null);
  });
  recorder.onError((err) => {
    isRecording = false;
    const rj = stopRejecter; stopResolver = null; stopRejecter = null;
    if (rj) rj(new Error(err.errMsg || '录音失败'));
  });
  return recorder;
}

export function startRecord(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (isRecording) return resolve();
    const rm = getRecorder();
    let started = false;
    rm.onStart(() => { if (!started) { started = true; isRecording = true; resolve(); } });
    rm.start({
      duration: MAX_DURATION_MS,
      sampleRate: 16000,
      numberOfChannels: 1,
      encodeBitRate: 48000,
      format: 'mp3',
    });
    setTimeout(() => { if (!started) reject(new Error('录音启动超时')); }, 3000);
  });
}

export function stopRecord(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    if (!isRecording) return resolve(null);
    stopResolver = resolve;
    stopRejecter = reject;
    getRecorder().stop();
  });
}

export function isRecordingNow(): boolean {
  return isRecording;
}
