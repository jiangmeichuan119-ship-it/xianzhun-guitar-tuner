"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type GameState = "idle" | "playing" | "paused" | "gameover";
type Entity = { x: number; y: number; r: number; speed: number; kind: "meteor" | "crystal"; spin: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number };

const W = 720;
const H = 920;

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<GameState>("idle");
  const keys = useRef({ left: false, right: false });
  const [state, setState] = useState<GameState>("idle");
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [combo, setCombo] = useState(1);
  const [time, setTime] = useState(45);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const saved = Number(localStorage.getItem("star-drift-best") || 0);
    setBest(saved);
  }, []);

  const beep = useCallback((frequency: number, duration: number, type: OscillatorType = "sine") => {
    if (muted) return;
    try {
      const AudioCtx = window.AudioContext || (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audio = new AudioCtx();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, audio.currentTime);
      gain.gain.setValueAtTime(0.08, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
      osc.connect(gain).connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + duration);
    } catch { /* audio is optional */ }
  }, [muted]);

  const startGame = useCallback(() => {
    setScore(0); setCombo(1); setTime(45);
    stateRef.current = "playing";
    setState("playing");
    beep(520, 0.12, "triangle");
  }, [beep]);

  const togglePause = useCallback(() => {
    const next = stateRef.current === "paused" ? "playing" : stateRef.current === "playing" ? "paused" : stateRef.current;
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    const onKey = (down: boolean) => (event: KeyboardEvent) => {
      if (["ArrowLeft", "a", "A"].includes(event.key)) keys.current.left = down;
      if (["ArrowRight", "d", "D"].includes(event.key)) keys.current.right = down;
      if (down && event.key === " ") {
        event.preventDefault();
        if (stateRef.current === "idle" || stateRef.current === "gameover") startGame(); else togglePause();
      }
    };
    const kd = onKey(true), ku = onKey(false);
    window.addEventListener("keydown", kd); window.addEventListener("keyup", ku);
    return () => { window.removeEventListener("keydown", kd); window.removeEventListener("keyup", ku); };
  }, [startGame, togglePause]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let previous = performance.now();
    let elapsed = 0;
    let spawn = 0;
    let playerX = W / 2;
    let currentScore = 0;
    let currentCombo = 1;
    let lastCrystal = 0;
    let demoDir = 1;
    let entities: Entity[] = [];
    let particles: Particle[] = [];
    const stars = Array.from({ length: 100 }, (_, i) => ({ x: (i * 83.7) % W, y: (i * 137.3) % H, s: 0.5 + (i % 5) * 0.35, z: 0.3 + (i % 7) * 0.12 }));

    const burst = (x: number, y: number, color: string, count = 16) => {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2, speed = 70 + Math.random() * 180;
        particles.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 1, color, size: 2 + Math.random() * 5 });
      }
    };

    const resetRound = () => {
      elapsed = 0; spawn = 0; playerX = W / 2; currentScore = 0; currentCombo = 1; lastCrystal = 0; entities = []; particles = [];
    };

    const finish = () => {
      stateRef.current = "gameover"; setState("gameover");
      setScore(Math.floor(currentScore));
      setBest(prev => {
        const next = Math.max(prev, Math.floor(currentScore));
        localStorage.setItem("star-drift-best", String(next));
        return next;
      });
      beep(125, 0.45, "sawtooth");
    };

    const drawShip = (x: number, y: number) => {
      ctx.save(); ctx.translate(x, y);
      const flame = 18 + Math.sin(performance.now() / 45) * 7;
      const glow = ctx.createRadialGradient(0, 14, 2, 0, 14, 60);
      glow.addColorStop(0, "rgba(86,240,255,.75)"); glow.addColorStop(1, "rgba(86,240,255,0)");
      ctx.fillStyle = glow; ctx.fillRect(-65, -42, 130, 125);
      ctx.fillStyle = "#ff4fd8"; ctx.beginPath(); ctx.moveTo(-10, 27); ctx.lineTo(0, 27 + flame); ctx.lineTo(10, 27); ctx.fill();
      ctx.fillStyle = "#55edff"; ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(38, 30); ctx.lineTo(12, 22); ctx.lineTo(0, 34); ctx.lineTo(-12, 22); ctx.lineTo(-38, 30); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "white"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#101331"; ctx.beginPath(); ctx.ellipse(0, -8, 9, 17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#bafcff"; ctx.beginPath(); ctx.ellipse(0, -12, 4, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };

    const frame = (now: number) => {
      const dt = Math.min((now - previous) / 1000, 0.034); previous = now;
      const playing = stateRef.current === "playing";
      if (playing) {
        if (elapsed === 0) resetRound();
        elapsed += dt; spawn -= dt;
        const remaining = Math.max(0, 45 - elapsed);
        setTime(Math.ceil(remaining));
        if (remaining <= 0) finish();
        const autoDemo = new URLSearchParams(location.search).has("demo");
        if (autoDemo) {
          if (playerX > W - 130) demoDir = -1;
          if (playerX < 130) demoDir = 1;
          playerX += demoDir * 210 * dt;
        } else {
          const dir = (keys.current.right ? 1 : 0) - (keys.current.left ? 1 : 0);
          playerX += dir * 430 * dt;
        }
        playerX = Math.max(54, Math.min(W - 54, playerX));
        if (spawn <= 0) {
          spawn = Math.max(0.24, 0.58 - elapsed * 0.006);
          const crystal = Math.random() < 0.28;
          entities.push({ x: 48 + Math.random() * (W - 96), y: -50, r: crystal ? 18 : 25 + Math.random() * 18, speed: (crystal ? 230 : 200) + Math.random() * 150 + elapsed * 2.2, kind: crystal ? "crystal" : "meteor", spin: Math.random() * 6 });
        }
        entities.forEach(e => { e.y += e.speed * dt; e.spin += dt * 2.5; });
        for (let i = entities.length - 1; i >= 0; i--) {
          const e = entities[i];
          if (Math.hypot(e.x - playerX, e.y - 820) < e.r + 26) {
            if (e.kind === "crystal") {
              currentCombo = now - lastCrystal < 2400 ? Math.min(8, currentCombo + 1) : 2;
              lastCrystal = now; currentScore += 100 * currentCombo;
              setScore(Math.floor(currentScore)); setCombo(currentCombo); burst(e.x, e.y, "#ffe85c", 22); beep(620 + currentCombo * 55, .09, "triangle");
              entities.splice(i, 1);
            } else {
              burst(playerX, 820, "#ff4f75", 42); currentScore = Math.max(0, currentScore - 180); setScore(Math.floor(currentScore)); currentCombo = 1; setCombo(1);
              entities.splice(i, 1); beep(90, .24, "square");
            }
          } else if (e.y > H + 60) entities.splice(i, 1);
        }
        currentScore += dt * 12 * currentCombo;
        setScore(Math.floor(currentScore));
      } else if (stateRef.current === "idle" || stateRef.current === "gameover") {
        elapsed = 0;
      }
      particles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 90 * dt; p.life -= dt * 1.5; });
      particles = particles.filter(p => p.life > 0);

      const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#080b2a"); bg.addColorStop(.55, "#10144b"); bg.addColorStop(1, "#180b36"); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const nebula = ctx.createRadialGradient(W * .72, H * .32, 10, W * .72, H * .32, 360); nebula.addColorStop(0, "rgba(191,63,255,.18)"); nebula.addColorStop(1, "rgba(48,28,100,0)"); ctx.fillStyle = nebula; ctx.fillRect(0, 0, W, H);
      stars.forEach((s, i) => { const y = (s.y + now * .035 * s.z) % H; ctx.globalAlpha = .35 + Math.sin(now * .002 + i) * .25; ctx.fillStyle = i % 7 === 0 ? "#ff7ddf" : "#d8fbff"; ctx.beginPath(); ctx.arc(s.x, y, s.s, 0, Math.PI * 2); ctx.fill(); }); ctx.globalAlpha = 1;
      ctx.strokeStyle = "rgba(85,237,255,.10)"; ctx.lineWidth = 2;
      for (let y = H * .54; y < H; y += 58) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      for (let x = -W; x <= W * 2; x += 90) { ctx.beginPath(); ctx.moveTo(W / 2, H * .54); ctx.lineTo(x, H); ctx.stroke(); }

      entities.forEach(e => {
        ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.spin);
        if (e.kind === "crystal") {
          ctx.shadowColor = "#ffe85c"; ctx.shadowBlur = 28; ctx.fillStyle = "#ffe85c"; ctx.beginPath();
          for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? e.r * .45 : e.r; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill();
          ctx.strokeStyle = "white"; ctx.lineWidth = 2; ctx.stroke();
        } else {
          ctx.shadowColor = "#a64cff"; ctx.shadowBlur = 18; ctx.fillStyle = "#4c397d"; ctx.beginPath();
          for (let i = 0; i < 9; i++) { const a = i * Math.PI * 2 / 9, r = e.r * (.78 + Math.random() * .2); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill();
          ctx.strokeStyle = "#a98cff"; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = "#27214f"; ctx.beginPath(); ctx.arc(-e.r * .2, -e.r * .12, e.r * .22, 0, Math.PI * 2); ctx.fill();
        } ctx.restore();
      });
      particles.forEach(p => { ctx.globalAlpha = p.life; ctx.fillStyle = p.color; ctx.fillRect(p.x, p.y, p.size, p.size); }); ctx.globalAlpha = 1;
      drawShip(playerX, 820);

      if (stateRef.current === "paused") { ctx.fillStyle = "rgba(5,7,28,.65)"; ctx.fillRect(0, 0, W, H); ctx.fillStyle = "white"; ctx.font = "700 50px Arial"; ctx.textAlign = "center"; ctx.fillText("已暂停", W / 2, H / 2); ctx.font = "24px Arial"; ctx.fillStyle = "#9df6ff"; ctx.fillText("按空格继续航行", W / 2, H / 2 + 48); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [beep]);

  const touch = (direction: "left" | "right", active: boolean) => { keys.current[direction] = active; };

  return (
    <main className="shell">
      <section className="intro">
        <div className="eyebrow"><span /> CODEX ARCADE · 001</div>
        <h1>星轨<br/><em>穿梭</em></h1>
        <p className="lead">在坍缩的星河里，活过最后 45 秒。收集星晶，避开陨石，让连击成为你的推进器。</p>
        <div className="rules">
          <div><b>← →</b><span>驾驶飞船</span></div>
          <div><b>✦</b><span>星晶加分</span></div>
          <div><b>SPACE</b><span>开始 / 暂停</span></div>
        </div>
        <div className="signature">A tiny game designed & built by Codex.</div>
      </section>

      <section className="cabinet" aria-label="星轨穿梭小游戏">
        <div className="cabinet-top"><span>STAR / DRIFT</span><button className="sound" onClick={() => setMuted(v => !v)} aria-label={muted ? "打开声音" : "关闭声音"}>{muted ? "◌" : "◉"}</button></div>
        <div className="stats">
          <div><small>得分</small><strong>{String(score).padStart(5, "0")}</strong></div>
          <div className="combo"><small>连击</small><strong>×{combo}</strong></div>
          <div><small>时间</small><strong>{String(time).padStart(2, "0")}<i>s</i></strong></div>
        </div>
        <div className="screen">
          <canvas ref={canvasRef} width={W} height={H} aria-label="游戏画面：驾驶飞船躲避陨石并收集星晶" />
          {(state === "idle" || state === "gameover") && (
            <div className="overlay">
              <div className="orbit"><span>✦</span></div>
              <p>{state === "gameover" ? "本次航行结束" : "准备进入星轨"}</p>
              {state === "gameover" && <div className="final-score">{score}<small>PTS</small></div>}
              <button onClick={startGame}>{state === "gameover" ? "再飞一次" : "开始航行"}<span>↗</span></button>
              <small>或按空格键</small>
            </div>
          )}
        </div>
        <div className="controls">
          <button onPointerDown={() => touch("left", true)} onPointerUp={() => touch("left", false)} onPointerLeave={() => touch("left", false)} aria-label="向左移动">←</button>
          <div className="best"><small>最佳纪录</small><b>{String(best).padStart(5, "0")}</b></div>
          <button onPointerDown={() => touch("right", true)} onPointerUp={() => touch("right", false)} onPointerLeave={() => touch("right", false)} aria-label="向右移动">→</button>
        </div>
      </section>
    </main>
  );
}
