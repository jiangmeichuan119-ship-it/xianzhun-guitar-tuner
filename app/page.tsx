"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type GuitarString = { id: string; label: string; octave: number; frequency: number; description: string };

const STRINGS: GuitarString[] = [
  { id: "E2", label: "E", octave: 2, frequency: 82.41, description: "6 弦" },
  { id: "A2", label: "A", octave: 2, frequency: 110, description: "5 弦" },
  { id: "D3", label: "D", octave: 3, frequency: 146.83, description: "4 弦" },
  { id: "G3", label: "G", octave: 3, frequency: 196, description: "3 弦" },
  { id: "B3", label: "B", octave: 3, frequency: 246.94, description: "2 弦" },
  { id: "E4", label: "E", octave: 4, frequency: 329.63, description: "1 弦" },
];

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

function detectPitch(buffer: Float32Array, sampleRate: number) {
  let rms = 0;
  for (const value of buffer) rms += value * value;
  rms = Math.sqrt(rms / buffer.length);
  if (rms < 0.012) return { frequency: 0, level: Math.min(100, rms * 900) };

  let start = 0, end = buffer.length - 1;
  const threshold = 0.18;
  for (let i = 0; i < buffer.length / 2; i++) if (Math.abs(buffer[i]) < threshold) { start = i; break; }
  for (let i = 1; i < buffer.length / 2; i++) if (Math.abs(buffer[buffer.length - i]) < threshold) { end = buffer.length - i; break; }
  const signal = buffer.slice(start, end);
  const correlations = new Float32Array(Math.floor(signal.length / 2));
  let bestOffset = -1, bestCorrelation = 0, found = false;

  const minOffset = Math.floor(sampleRate / 420);
  const maxOffset = Math.min(Math.floor(sampleRate / 60), correlations.length - 1);
  for (let offset = minOffset; offset <= maxOffset; offset++) {
    let difference = 0;
    for (let i = 0; i < correlations.length; i++) difference += Math.abs(signal[i] - signal[i + offset]);
    const correlation = 1 - difference / correlations.length;
    correlations[offset] = correlation;
    if (correlation > 0.88 && correlation > bestCorrelation) {
      found = true; bestCorrelation = correlation; bestOffset = offset;
    } else if (found && correlation < bestCorrelation - 0.01) break;
  }
  if (bestOffset < 1) return { frequency: 0, level: Math.min(100, rms * 900) };
  const prev = correlations[bestOffset - 1], current = correlations[bestOffset], next = correlations[bestOffset + 1];
  const shift = (next - prev) / Math.max(0.0001, 2 * (2 * current - prev - next));
  return { frequency: sampleRate / (bestOffset + shift), level: Math.min(100, rms * 900) };
}

function getNote(frequency: number, concertA: number) {
  const midiFloat = 69 + 12 * Math.log2(frequency / concertA);
  const midi = Math.round(midiFloat);
  const target = concertA * Math.pow(2, (midi - 69) / 12);
  return { name: NOTE_NAMES[(midi + 120) % 12], octave: Math.floor(midi / 12) - 1, target, cents: Math.round(1200 * Math.log2(frequency / target)) };
}

export default function Home() {
  const audioContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number>(0);
  const historyRef = useRef<number[]>([]);
  const [listening, setListening] = useState(false);
  const [permissionError, setPermissionError] = useState("");
  const [frequency, setFrequency] = useState(0);
  const [level, setLevel] = useState(0);
  const [concertA, setConcertA] = useState(440);
  const [selectedString, setSelectedString] = useState("auto");
  const [playingTone, setPlayingTone] = useState("");
  const toneRef = useRef<{ oscillator: OscillatorNode; context: AudioContext } | null>(null);

  const detected = useMemo(() => frequency ? getNote(frequency, concertA) : null, [frequency, concertA]);
  const targetString = STRINGS.find(string => string.id === selectedString);
  const targetFrequency = targetString ? targetString.frequency * (concertA / 440) : detected?.target ?? 0;
  const cents = frequency && targetFrequency ? Math.max(-50, Math.min(50, Math.round(1200 * Math.log2(frequency / targetFrequency)))) : 0;
  const inTune = frequency > 0 && Math.abs(cents) <= 5;
  const direction = !frequency ? "弹响一根弦" : inTune ? "音准正确" : cents < 0 ? "偏低 · 请调紧" : "偏高 · 请调松";

  const stopListening = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    audioContextRef.current?.close();
    audioContextRef.current = null;
    historyRef.current = [];
    setListening(false); setFrequency(0); setLevel(0);
  }, []);

  const startListening = useCallback(async () => {
    setPermissionError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("当前浏览器不支持麦克风调音");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
      const AudioCtx = window.AudioContext || (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const context = new AudioCtx();
      const analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      context.createMediaStreamSource(stream).connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      streamRef.current = stream; audioContextRef.current = context; setListening(true);
      const analyze = () => {
        analyser.getFloatTimeDomainData(buffer as Float32Array<ArrayBuffer>);
        const result = detectPitch(buffer, context.sampleRate);
        setLevel(result.level);
        if (result.frequency >= 60 && result.frequency <= 450) {
          historyRef.current.push(result.frequency);
          if (historyRef.current.length > 5) historyRef.current.shift();
          const sorted = [...historyRef.current].sort((a, b) => a - b);
          setFrequency(sorted[Math.floor(sorted.length / 2)]);
        } else if (result.frequency === 0) {
          historyRef.current = [];
          setFrequency(0);
        }
        frameRef.current = requestAnimationFrame(analyze);
      };
      analyze();
    } catch (error) {
      const message = error instanceof DOMException && error.name === "NotAllowedError" ? "需要允许麦克风权限才能识别音高" : error instanceof Error ? error.message : "无法启动麦克风";
      setPermissionError(message); setListening(false);
    }
  }, []);

  const stopTone = useCallback(() => {
    if (!toneRef.current) return;
    try { toneRef.current.oscillator.stop(); toneRef.current.context.close(); } catch { /* already stopped */ }
    toneRef.current = null; setPlayingTone("");
  }, []);

  const playTone = useCallback((string: GuitarString) => {
    if (playingTone === string.id) { stopTone(); return; }
    stopTone();
    const AudioCtx = window.AudioContext || (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new AudioCtx();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = string.frequency * (concertA / 440);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.13, context.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.035, context.currentTime + 1.6);
    oscillator.connect(gain).connect(context.destination); oscillator.start();
    toneRef.current = { oscillator, context }; setPlayingTone(string.id);
  }, [concertA, playingTone, stopTone]);

  useEffect(() => () => { stopListening(); stopTone(); }, [stopListening, stopTone]);

  const gaugeAngle = cents * 1.42;
  return (
    <main className="tuner-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="弦准调音器首页"><span>弦</span><div>弦准<small>STRING TRUE</small></div></a>
        <div className="top-status"><span className={listening ? "live" : ""} />{listening ? "正在聆听" : "麦克风未开启"}</div>
        <button className="calibration" onClick={() => setConcertA(value => value >= 448 ? 432 : value + 1)} aria-label="调整 A4 校准频率">A4 = {concertA} Hz <span>↻</span></button>
      </header>

      <section className="hero" id="top">
        <div className="copy">
          <p className="kicker">ACOUSTIC INSTRUMENT TOOL · 01</p>
          <h1>听见每一次<br/><em>恰到好处</em>的振动</h1>
          <p>专业级吉他调音器，直接在浏览器里分析声音。无需下载，无需连接线，只需弹响琴弦。</p>
          <div className="privacy"><span>⌁</span><div><b>声音只在你的设备上处理</b><small>不会录音，也不会上传任何音频</small></div></div>
        </div>

        <div className={`tuner ${inTune ? "is-tuned" : ""}`}>
          <div className="tuner-head"><span>CHROMATIC TUNER</span><span>{selectedString === "auto" ? "AUTO" : `LOCK · ${selectedString}`}</span></div>
          <div className="gauge">
            <div className="scale-labels"><span>♭ 50</span><span>♭ 25</span><span>0</span><span>♯ 25</span><span>♯ 50</span></div>
            <div className="arc"><i className="sweet-spot" />{Array.from({length: 21}, (_, index) => <i key={index} className="tick" style={{ "--tick": index } as React.CSSProperties} />)}</div>
            <div className="needle" style={{ transform: `translateX(-50%) rotate(${gaugeAngle}deg)` }}><span /></div>
            <div className="note-readout">
              <span className="hz">{frequency ? `${frequency.toFixed(1)} Hz` : "— Hz"}</span>
              <strong>{targetString?.label ?? detected?.name ?? "—"}<sup>{targetString?.octave ?? detected?.octave ?? ""}</sup></strong>
              <b className={inTune ? "correct" : ""}>{direction}</b>
              <small>{frequency ? `${cents > 0 ? "+" : ""}${cents} cents` : "等待声音"}</small>
            </div>
          </div>
          <div className="input-meter"><span>INPUT</span><div>{Array.from({length: 18}, (_, index) => <i key={index} className={index / 18 * 100 < level ? "active" : ""} />)}</div><b>{level > 4 ? "GOOD" : "LOW"}</b></div>
          {permissionError && <p className="error" role="alert">{permissionError}</p>}
          <button className={`listen ${listening ? "stop" : ""}`} onClick={listening ? stopListening : startListening}><span>{listening ? "■" : "●"}</span>{listening ? "停止聆听" : "开启麦克风"}</button>
        </div>
      </section>

      <section className="strings-section" aria-labelledby="strings-title">
        <div className="section-heading"><div><p>STANDARD TUNING · E A D G B E</p><h2 id="strings-title">选择琴弦，或让它自动识别</h2></div><button className={selectedString === "auto" ? "selected" : ""} onClick={() => setSelectedString("auto")}>自动识别 <span>✦</span></button></div>
        <div className="strings">
          {STRINGS.map((string, index) => (
            <article key={string.id} className={selectedString === string.id ? "selected" : ""} onClick={() => setSelectedString(string.id)}>
              <div className="string-line" style={{ "--weight": `${2 + (5 - index) * .7}px` } as React.CSSProperties} />
              <div className="string-number">{6 - index}</div>
              <strong>{string.label}<sup>{string.octave}</sup></strong>
              <div className="string-meta"><span>{string.description}</span><b>{(string.frequency * concertA / 440).toFixed(2)} Hz</b></div>
              <button onClick={event => { event.stopPropagation(); playTone(string); }} aria-label={`${playingTone === string.id ? "停止" : "播放"}${string.id}参考音`}>{playingTone === string.id ? "■" : "▶"}</button>
            </article>
          ))}
        </div>
      </section>

      <footer><span>为标准六弦吉他设计</span><span>建议在安静环境中使用 · 距离琴体 20–40 cm</span></footer>
    </main>
  );
}
