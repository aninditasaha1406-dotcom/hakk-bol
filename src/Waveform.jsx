import React, { useEffect, useRef } from "react";

const BARS = 28;

// Live microphone level while listening (when the browser allows it),
// and a gentle synthetic wave while the assistant is speaking.
export default function Waveform({ status }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);

    let raf;
    let stream;
    let audioCtx;
    let analyser;
    let data;
    let cancelled = false;

    const color = status === "speaking" ? "#b45309" : "#15803d";

    const draw = (t) => {
      ctx.clearRect(0, 0, W, H);
      const gap = 4;
      const bw = (W - gap * (BARS - 1)) / BARS;
      if (analyser) analyser.getByteFrequencyData(data);
      for (let i = 0; i < BARS; i++) {
        let level;
        if (status === "speaking") level = 0.25 + 0.5 * Math.abs(Math.sin(t / 220 + i * 0.55)) * Math.abs(Math.sin(t / 530 + i));
        else if (status === "listening" && analyser) level = data[Math.floor((i / BARS) * data.length * 0.6)] / 255;
        else if (status === "listening") level = 0.12 + 0.1 * Math.abs(Math.sin(t / 400 + i));
        else level = 0.06;
        const h = Math.max(4, level * H);
        ctx.fillStyle = color;
        ctx.globalAlpha = status === "idle" || status === "ended" ? 0.25 : 0.9;
        const x = i * (bw + gap);
        const r = Math.min(bw / 2, 4);
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, (H - h) / 2, bw, h, r) : ctx.rect(x, (H - h) / 2, bw, h);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };

    async function setup() {
      if (status === "listening" && navigator.mediaDevices?.getUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          if (cancelled) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 128;
          data = new Uint8Array(analyser.frequencyBinCount);
          audioCtx.createMediaStreamSource(stream).connect(analyser);
        } catch {
          /* no level meter, the synthetic wave is used instead */
        }
      }
      if (!cancelled) raf = requestAnimationFrame(draw);
    }
    setup();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      audioCtx?.close().catch(() => {});
    };
  }, [status]);

  return <canvas ref={canvasRef} className="waveform" aria-hidden="true" />;
}
