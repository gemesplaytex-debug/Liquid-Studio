import JSZip from 'jszip';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { DEFAULT_SITE_CONFIG, SceneState, SiteExportConfig } from '../types';
import { BLUR_FRAG_SHADER, FRAGMENT_SHADER, VERTEX_SHADER } from './webglRenderer';

export function exportCanvasPNG(canvas: HTMLCanvasElement, filename = 'liquid-studio.png') {
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

/**
 * Selects appropriate H.264 (AVC) profile + level strings based on macroblock count
 * and macroblock rate (ITU-T H.264 Table A-1). Ensures 1080p120 uses Level 5.1/5.2
 * and 4K60/4K120 uses Level 5.2/6.0 instead of failing at Level 4.0/5.0.
 */
export function getH264CodecCandidates(width: number, height: number, fps: number): string[] {
  const mbFrame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const mbSec = mbFrame * Math.max(1, fps);

  // Ordered levels with [hex, maxMbFrame, maxMbSec]
  const levels: Array<[string, number, number]> = [
    ['28', 8192, 245760],      // Level 4.0 (1080p30)
    ['2a', 8704, 522240],      // Level 4.2 (1080p60)
    ['32', 22080, 589824],     // Level 5.0 (1080p72)
    ['33', 36864, 983040],     // Level 5.1 (1080p120 / 4K30)
    ['34', 36864, 2073600],    // Level 5.2 (4K60 / 1080p240)
    ['3c', 139264, 4177920],   // Level 6.0 (4K120 / 8K30)
  ];

  let startIdx = levels.findIndex(([, maxF, maxS]) => mbFrame <= maxF && mbSec <= maxS);
  if (startIdx < 0) startIdx = levels.length - 1;

  const chosenLevels = levels.slice(startIdx).map(([hex]) => hex);
  // Try High (6400), Main (4d00), Baseline (4200) at the required level and higher
  const candidates: string[] = [];
  for (const lvl of chosenLevels) {
    candidates.push(`avc1.6400${lvl}`);
  }
  for (const lvl of chosenLevels) {
    candidates.push(`avc1.4d00${lvl}`);
  }
  for (const lvl of chosenLevels) {
    candidates.push(`avc1.4200${lvl}`);
  }
  return candidates;
}

export async function exportSceneMP4(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  duration: number,
  fps: number,
  renderFrame: (time: number) => Promise<void> | void,
  onProgress: (pct: number) => void,
  filename = 'liquid-studio.mp4',
  audioBuffer?: AudioBuffer | null,
  onNotice?: (msg: string) => void
): Promise<void> {
  const encW = Math.max(2, width % 2 === 0 ? width : width - 1);
  const encH = Math.max(2, height % 2 === 0 ? height : height - 1);
  canvas.width = encW;
  canvas.height = encH;

  const supportsWebCodecs = typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  if (supportsWebCodecs) {
    const codecCandidates = getH264CodecCandidates(encW, encH, fps);
    const targetBitrate = Math.min(36_000_000, Math.max(8_000_000, Math.round(encW * encH * fps * 0.14)));
    let chosenCodec: string | null = null;
    for (const codec of codecCandidates) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width: encW,
          height: encH,
          bitrate: targetBitrate,
          framerate: fps,
        });
        if (res.supported) {
          chosenCodec = codec;
          break;
        }
      } catch {
        // try next
      }
    }

    if (chosenCodec) {
      console.info(`[Liquid Studio] MP4 Export: ${encW}x${encH}@${fps}fps, codec=${chosenCodec}, bitrate=${Math.round(targetBitrate / 1e6)}Mbps`);

      // Check if AAC WebCodecs audio muxing is supported when audioBuffer is provided
      let useAudio = false;
      let audioSampleRate = 48000;
      let audioChannels = 2;
      if (audioBuffer && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
        audioSampleRate = audioBuffer.sampleRate;
        audioChannels = Math.min(2, audioBuffer.numberOfChannels);
        try {
          const aSup = await AudioEncoder.isConfigSupported({
            codec: 'mp4a.40.2',
            numberOfChannels: audioChannels,
            sampleRate: audioSampleRate,
            bitrate: 192_000,
          });
          useAudio = !!aSup.supported;
          if (!useAudio) {
            onNotice?.('AAC AudioEncoder не поддерживается в этом браузере — MP4 экспортирован без звука.');
          }
        } catch {
          useAudio = false;
        }
      }

      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: {
          codec: 'avc',
          width: encW,
          height: encH,
        },
        ...(useAudio
          ? {
              audio: {
                codec: 'aac',
                numberOfChannels: audioChannels,
                sampleRate: audioSampleRate,
              },
            }
          : {}),
        fastStart: 'in-memory',
      });

      let encoderError: Error | null = null;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });

      encoder.configure({
        codec: chosenCodec,
        width: encW,
        height: encH,
        bitrate: targetBitrate,
        framerate: fps,
      });

      const totalFrames = Math.max(1, Math.round(duration * fps));
      const keyframeInterval = Math.max(1, Math.round(fps * 2));

      try {
        for (let f = 0; f < totalFrames; f++) {
          if (encoderError) throw encoderError;
          const t = f / fps;
          await renderFrame(t);

          // Exact zero-drift microsecond timestamps (avoids rounding drift at 24/60/120fps on long videos)
          const timestampUs = Math.round((f * 1_000_000) / fps);
          const nextTimestampUs = Math.round(((f + 1) * 1_000_000) / fps);
          const durationUs = Math.max(1, nextTimestampUs - timestampUs);

          const vf = new VideoFrame(canvas, {
            timestamp: timestampUs,
            duration: durationUs,
          });
          try {
            encoder.encode(vf, { keyFrame: f % keyframeInterval === 0 });
          } finally {
            vf.close();
          }

          // Strict queue backpressure to keep memory bounded on 120fps / long renders
          while (encoder.encodeQueueSize > 4) {
            if (encoderError) throw encoderError;
            await new Promise((r) => setTimeout(r, 4));
          }

          if (f % 4 === 0 || f === totalFrames - 1) {
            onProgress(Math.round(((f + 1) / totalFrames) * (useAudio ? 90 : 100)));
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        await encoder.flush();
      } finally {
        if (encoder.state !== 'closed') encoder.close();
      }

      // Encode and mux AAC Audio track aligned to exact encoded video duration!
      if (useAudio && audioBuffer) {
        let audioError: Error | null = null;
        const audioEncoder = new AudioEncoder({
          output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
          error: (err) => {
            audioError = err instanceof Error ? err : new Error(String(err));
          },
        });
        audioEncoder.configure({
          codec: 'mp4a.40.2',
          numberOfChannels: audioChannels,
          sampleRate: audioSampleRate,
          bitrate: 192_000,
        });

        const exactVideoSec = totalFrames / fps;
        const totalSamples = Math.round(exactVideoSec * audioSampleRate);
        const chunkFrames = 4096;
        const chData: Float32Array[] = [];
        for (let c = 0; c < audioChannels; c++) {
          chData.push(audioBuffer.getChannelData(Math.min(c, audioBuffer.numberOfChannels - 1)));
        }
        const srcLen = Math.max(1, audioBuffer.length);
        const reusablePlanar = new Float32Array(chunkFrames * audioChannels);

        try {
          let chunkIdx = 0;
          for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
            if (audioError) throw audioError;
            const frames = Math.min(chunkFrames, totalSamples - offset);
            const buf = frames === chunkFrames ? reusablePlanar : new Float32Array(frames * audioChannels);
            for (let c = 0; c < audioChannels; c++) {
              const src = chData[c];
              const dstBase = c * frames;
              for (let i = 0; i < frames; i++) {
                buf[dstBase + i] = src[(offset + i) % srcLen];
              }
            }
            const ad = new AudioData({
              format: 'f32-planar',
              sampleRate: audioSampleRate,
              numberOfFrames: frames,
              numberOfChannels: audioChannels,
              timestamp: Math.round((offset * 1_000_000) / audioSampleRate),
              data: buf,
            });
            try {
              audioEncoder.encode(ad);
            } finally {
              ad.close();
            }

            while (audioEncoder.encodeQueueSize > 8) {
              if (audioError) throw audioError;
              await new Promise((r) => setTimeout(r, 4));
            }
            chunkIdx++;
            if (chunkIdx % 16 === 0) {
              onProgress(90 + Math.round(((offset + frames) / Math.max(1, totalSamples)) * 9));
              await new Promise((r) => setTimeout(r, 0));
            }
          }
          await audioEncoder.flush();
        } finally {
          if (audioEncoder.state !== 'closed') audioEncoder.close();
        }
        onProgress(100);
      }

      muxer.finalize();

      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename.endsWith('.mp4') ? filename : `${filename}.mp4`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 6000);
      return;
    }
  }

  // WebCodecs unavailable or unsupported H.264 config -> clear notice & safe fallback
  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    throw new Error(
      'WebCodecs (VideoEncoder) и MediaRecorder недоступны в этом браузере. Для экспорта MP4 откройте Liquid Studio в Chrome/Edge (HTTPS или localhost) либо используйте Desktop .exe.'
    );
  }

  const fallbackReason = supportsWebCodecs
    ? `Кодек H.264 для ${encW}×${encH}@${fps}fps не поддерживается WebCodecs — использован резервный экспорт MediaRecorder (без аудио).`
    : 'WebCodecs недоступен в этом браузере — использован резервный экспорт MediaRecorder (без аудио). Для H.264+AAC используйте Chrome/Edge или Desktop .exe.';
  console.warn('[Liquid Studio]', fallbackReason);
  onNotice?.(fallbackReason);

  const mimeCandidates = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(
    stream,
    mimeType ? { mimeType, videoBitsPerSecond: 16_000_000 } : { videoBitsPerSecond: 16_000_000 }
  );

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = mimeType.includes('mp4')
        ? filename
        : filename.replace(/\.mp4$/, '.webm');
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 6000);
      resolve();
    };
  });

  recorder.start();
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const frameMs = 1000 / fps;
  for (let f = 0; f <= totalFrames; f++) {
    await renderFrame(Math.min(duration, f / fps));
    onProgress(Math.round((f / totalFrames) * 100));
    await new Promise((r) => setTimeout(r, Math.max(8, frameMs * 0.85)));
  }
  recorder.stop();
  await done;
}

/**
 * Production-grade Standalone Interactive Website Builder (index.html):
 * Includes WebGL2 Dual Kawase Blur, Liquid Glass Shapes + Text, Parenting,
 * Visibility Windows + Enter/Exit FX, Drag Axis Locking + Spring Back,
 * Multi-step Delayed Action Chains, Play-Range buttons, and 16 Google Fonts.
 */
export function generateStandaloneHTML(
  scene: SceneState,
  configInput?: Partial<SiteExportConfig>
): string {
  const config: SiteExportConfig = {
    ...DEFAULT_SITE_CONFIG,
    ...(scene.siteConfig ?? {}),
    ...(configInput ?? {}),
  };
  const safeSceneJson = JSON.stringify(scene).replace(/<\/script>/gi, '<\\/script>');
  const safeVert = JSON.stringify(VERTEX_SHADER);
  const safeBlurFrag = JSON.stringify(BLUR_FRAG_SHADER);
  const safeMainFrag = JSON.stringify(FRAGMENT_SHADER);
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const scrollH = config.scrollTrigger ? `${Math.max(150, config.scrollHeightVh || 400)}vh` : '100%';
  const enableTextOverlay = config.accessibleTextOverlay !== false;

  // Build static semantic HTML text overlay (SEO-indexable before JS runs + selectable at runtime)
  const layerMapForSeo = new Map(scene.layers.map((l) => [l.id, l]));
  const isInteractiveLayer = (id: string): boolean => {
    let cur = layerMapForSeo.get(id);
    let guard = 0;
    while (cur && guard < 10) {
      if (cur.interaction && cur.interaction.trigger !== 'none') return true;
      cur = cur.parentId ? layerMapForSeo.get(cur.parentId) : undefined;
      guard++;
    }
    return false;
  };
  const textLayers = scene.layers.filter((l) => l.type === 'text');
  const maxFontSize = textLayers.reduce((m, l) => Math.max(m, l.fontSize), 0);
  let usedH1 = false;
  const seoTextMarkup = enableTextOverlay
    ? textLayers
        .map((l) => {
          const isH1 = !usedH1 && l.fontSize >= 64 && l.fontSize >= maxFontSize * 0.85;
          if (isH1) usedH1 = true;
          const tag = isH1 ? 'h1' : l.fontSize >= 44 ? 'h2' : 'p';
          const interactive = isInteractiveLayer(l.id);
          const cls = interactive ? 'ls-seo-text ls-interactive' : 'ls-seo-text';
          const alignTx = l.align === 'left' ? '0%' : l.align === 'right' ? '-100%' : '-50%';
          const styleAttr = [
            `left:${(l.x * scene.width).toFixed(1)}px`,
            `top:${(l.y * scene.height).toFixed(1)}px`,
            `font-family:'${esc(l.fontFamily)}',sans-serif`,
            `font-size:${l.fontSize}px`,
            `font-weight:${l.fontWeight}`,
            `letter-spacing:${l.letterSpacing}px`,
            `text-align:${l.align}`,
            `transform:translate(${alignTx},-50%) rotate(${l.rotation}deg)`,
          ].join(';');
          return `<${tag} class="${cls}" data-text-id="${esc(l.id)}" style="${styleAttr}">${esc(l.text)}</${tag}>`;
        })
        .join('\n  ')
    : '';

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<title>${esc(config.title)}</title>
<meta name="description" content="${esc(config.description)}" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Dela+Gothic+One&family=Golos+Text:wght@400;500;600;700;800;900&family=Inter:wght@400;600;800&family=JetBrains+Mono:wght@500;700&family=Manrope:wght@600;800&family=Montserrat:wght@600;800&family=Onest:wght@400;500;600;700;800;900&family=Oswald:wght@500;700&family=Outfit:wght@500;800&family=Playfair+Display:wght@700;800&family=Plus+Jakarta+Sans:wght@600;800&family=Press+Start+2P&family=Rubik+Mono+One&family=Russo+One&family=Space+Grotesk:wght@500;700&family=Syne:wght@700;800&family=Unbounded:wght@600;800;900&display=swap" rel="stylesheet" />
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  html {
    width: 100%;
    height: ${config.scrollTrigger ? 'auto' : '100%'};
    overflow-x: hidden;
    overflow-y: ${config.scrollTrigger ? 'auto' : 'hidden'};
    background: ${scene.background.color1 || '#05060b'};
  }
  body {
    width: 100%;
    min-height: ${scrollH};
    background: ${scene.background.color1 || '#05060b'};
    -webkit-font-smoothing: antialiased;
    user-select: none;
  }
  #stage {
    position: fixed; inset: 0;
    width: 100vw; height: 100vh;
    object-fit: ${config.fitMode};
    display: block;
    touch-action: ${config.scrollTrigger ? 'pan-y' : 'none'};
  }
  #scroll-bar {
    position: fixed; top: 0; left: 0; height: 3px; width: 0%;
    background: linear-gradient(90deg, #38bdf8, #818cf8, #ec4899);
    z-index: 50; pointer-events: none;
    display: ${config.scrollTrigger && config.showScrollProgress ? 'block' : 'none'};
  }
  #seo-text-layer {
    position: fixed; left: 0; top: 0;
    width: ${scene.width}px; height: ${scene.height}px;
    transform-origin: 0 0;
    pointer-events: none;
    overflow: hidden;
    z-index: 10;
  }
  #seo-cam {
    position: absolute; inset: 0;
    transform-origin: 0 0;
    pointer-events: none;
  }
  .ls-seo-text {
    position: absolute;
    margin: 0; padding: 0;
    line-height: 1.12;
    white-space: pre;
    color: transparent;
    background: transparent;
    pointer-events: auto;
    user-select: text;
    -webkit-user-select: text;
    cursor: text;
  }
  .ls-seo-text::selection {
    background: rgba(56, 189, 248, 0.35);
    color: rgba(255, 255, 255, 0.94);
  }
  .ls-seo-text.ls-interactive {
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
    cursor: inherit;
  }
</style>
</head>
<body>
<div id="scroll-bar"></div>
<canvas id="stage"></canvas>
${
  enableTextOverlay
    ? `<div id="seo-text-layer" role="region" aria-label="${esc(config.title)}">\n  <div id="seo-cam">\n  ${seoTextMarkup}\n  </div>\n</div>`
    : ''
}
<script>
const SCENE = ${safeSceneJson};
const FIT_MODE = ${JSON.stringify(config.fitMode)};
const AUTO_PLAY = ${JSON.stringify(config.scrollTrigger ? false : config.autoPlayTimeline)};
const SCROLL_TRIGGER = ${JSON.stringify(!!config.scrollTrigger)};
const VERT_SRC = ${safeVert};
const BLUR_FRAG = ${safeBlurFrag};
const MAIN_FRAG = ${safeMainFrag};

function evalBezier(t,x1,y1,x2,y2){
  let u=t;
  for(let i=0;i<6;i++){
    const sx=((3*x1-3*x2+1)*u+(3*x2-6*x1))*u*u+3*x1*u;
    const dx=(3*(3*x1-3*x2+1)*u+2*(3*x2-6*x1))*u+3*x1;
    if(Math.abs(dx)<1e-5) break;
    u-=(sx-t)/dx;
  }
  return ((3*y1-3*y2+1)*u+(3*y2-6*y1))*u*u+3*y1*u;
}
function ease(t,kind,b){
  const x=Math.max(0,Math.min(1,t));
  if(kind==='linear') return x;
  if(kind==='easeInOut') return evalBezier(x,0.45,0,0.55,1);
  if(kind==='easeOutExpo') return x===1?1:1-Math.pow(2,-10*x);
  if(kind==='easeOutBack'){const c1=1.70158,c3=c1+1;return 1+c3*Math.pow(x-1,3)+c1*Math.pow(x-1,2);}
  if(kind==='spring') return (x===0||x===1)?x:1-Math.exp(-6.5*x)*Math.cos(14*x);
  if(kind==='custom'){const [x1,y1,x2,y2]=b||[0.22,1,0.36,1];return evalBezier(x,x1,y1,x2,y2);}
  return x;
}
function sample(kfs,def,t){
  if(!kfs||!kfs.length) return def;
  const s=[...kfs].sort((a,b)=>a.time-b.time);
  if(t<=s[0].time) return s[0].value;
  if(t>=s[s.length-1].time) return s[s.length-1].value;
  for(let i=0;i<s.length-1;i++){
    if(t>=s[i].time&&t<=s[i+1].time){
      const r=(t-s[i].time)/Math.max(1e-6,s[i+1].time-s[i].time);
      return s[i].value+(s[i+1].value-s[i].value)*ease(r,s[i].easing,s[i].bezier);
    }
  }
  return def;
}
function hexRgb(h){
  const c=(h||'#ffffff').replace('#','');
  const f=c.length===3?c.split('').map(x=>x+x).join(''):c.padEnd(6,'0');
  const n=parseInt(f.slice(0,6),16);
  return [((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255];
}
function lerpHex(a,b,t){
  const cl=Math.max(0,Math.min(1,t)); if(cl<=0.002) return a; if(cl>=0.998) return b;
  const pa=hexRgb(a), pb=hexRgb(b);
  const r=Math.round((pa[0]+(pb[0]-pa[0])*cl)*255), g=Math.round((pa[1]+(pb[1]-pa[1])*cl)*255), bl=Math.round((pa[2]+(pb[2]-pa[2])*cl)*255);
  return '#'+((1<<24)|(r<<16)|(g<<8)|bl).toString(16).slice(1);
}
function getCenterPx(l,W,H){
  const ax=l.anchorX??0.5, ay=l.anchorY??0.5;
  const px=l.x*W, py=l.y*H;
  if(ax===0.5&&ay===0.5) return {cx:px,cy:py};
  const dx=(0.5-ax)*l.width, dy=(0.5-ay)*l.height, r=l.rotation*Math.PI/180;
  return {cx:px+dx*Math.cos(r)-dy*Math.sin(r), cy:py+dx*Math.sin(r)+dy*Math.cos(r)};
}

const KIND={rect:0,circle:1,capsule:2,polygon:3,star:4,squircle:5,ring:6,heart:7,diamond:8,blob:9,'custom-poly':10};
const MAT={'liquid-glass':0,frosted:1,gradient:2,solid:3,'media-mask':4};

const out=document.getElementById('stage');
out.width=SCENE.width; out.height=SCENE.height;
const outCtx=out.getContext('2d');
const bgC=document.createElement('canvas'); bgC.width=SCENE.width; bgC.height=SCENE.height;
const bgCtx=bgC.getContext('2d');
const txtC=document.createElement('canvas'); txtC.width=SCENE.width; txtC.height=SCENE.height;
const txtCtx=txtC.getContext('2d');
const glC=document.createElement('canvas'); glC.width=SCENE.width; glC.height=SCENE.height;
const gl=glC.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});

function comp(type,src){
  const s=gl.createShader(type); gl.shaderSource(s,src); gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) console.error('Shader error:',gl.getShaderInfoLog(s));
  return s;
}
function mkProg(vs,fs){
  const p=gl.createProgram(); gl.attachShader(p,comp(gl.VERTEX_SHADER,vs)); gl.attachShader(p,comp(gl.FRAGMENT_SHADER,fs)); gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS)) console.error('Program error:',gl.getProgramInfoLog(p));
  return p;
}
const mainProg=mkProg(VERT_SRC,MAIN_FRAG);
const blurProg=mkProg(VERT_SRC,BLUR_FRAG);

function mkTex(wrap){
  const t=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,0]));
  return t;
}
function mkFbo(w,h,wrap){
  const tex=mkTex(wrap); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  const fbo=gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null); return {fbo,tex,w,h};
}
const bgTex=mkTex(gl.MIRRORED_REPEAT), glassTxtTex=mkTex(gl.CLAMP_TO_EDGE), maskMediaTex=mkTex(gl.CLAMP_TO_EDGE);
const mmC=document.createElement('canvas'); mmC.width=SCENE.width; mmC.height=SCENE.height;
const mmCtx=mmC.getContext('2d');
const hw=Math.max(32,SCENE.width>>1), hh=Math.max(32,SCENE.height>>1);
const qw=Math.max(16,SCENE.width>>2), qh=Math.max(16,SCENE.height>>2);
const ew=Math.max(12,SCENE.width>>3), eh=Math.max(12,SCENE.height>>3);
const fH1=mkFbo(hw,hh,gl.MIRRORED_REPEAT), fH2=mkFbo(hw,hh,gl.MIRRORED_REPEAT);
const fQ1=mkFbo(qw,qh,gl.MIRRORED_REPEAT), fQ2=mkFbo(qw,qh,gl.MIRRORED_REPEAT);
const fE1=mkFbo(ew,eh,gl.MIRRORED_REPEAT), fE2=mkFbo(ew,eh,gl.MIRRORED_REPEAT);
const fT1=mkFbo(hw,hh,gl.CLAMP_TO_EDGE), fT2=mkFbo(hw,hh,gl.CLAMP_TO_EDGE);

const L={}, BL={uTex:gl.getUniformLocation(blurProg,'uTex'),uDir:gl.getUniformLocation(blurProg,'uDir')};
['uBgTex','uBlur1','uBlur2','uBlur3','uGlassTextTex','uGlassTextSoftTex','uMaskMediaTex','uHasGlassText','uCustomPolyCount','uCustomPolyPts','uGlassTextMat0','uGlassTextMat1','uGlassTextColor','uGlassTextGlowColor','uResolution','uTime','uPost','uPost2','uShapeCount','uGeom0','uGeom1','uGeom2','uMat0','uMat1','uMat2','uColor1','uColor2','uGlowColor','uStrokeColor']
  .forEach(n=>L[n]=gl.getUniformLocation(mainProg,n));

function blurPass(src,dst,dx,dy){
  gl.bindFramebuffer(gl.FRAMEBUFFER,dst.fbo); gl.viewport(0,0,dst.w,dst.h);
  gl.useProgram(blurProg); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,src);
  gl.uniform1i(BL.uTex,0); gl.uniform2f(BL.uDir,dx/dst.w,dy/dst.h); gl.drawArrays(gl.TRIANGLES,0,3);
}

const imgCache = new Map();
function getImg(src){
  if(!src) return null;
  if(imgCache.has(src)){ const i=imgCache.get(src); return i.complete&&i.naturalWidth?i:null; }
  const i=new Image(); i.crossOrigin='anonymous'; i.src=src; imgCache.set(src,i); return null;
}

// === INTERACTIVE ENGINE: Parenting + Drag Axis Lock + Multi-step Delayed Chains ===
const layerById = new Map(SCENE.layers.map(l=>[l.id,l]));
const state = {};
SCENE.layers.forEach(l => {
  const hid = !!l.hiddenInitially;
  state[l.id] = {
    toggled:false, hovered:false,
    dx:0, dy:0, scaleX:hid?0.85:1, scaleY:hid?0.85:1, dRot:0, dTiltX:0, dTiltY:0, opMul:hid?0:1,
    dBlur:0, dRefr:0, dGlow:0, dCR:0, crMix:0, targetCR:24, colorMix:0, targetColor:'#ec4899',
    tDx:0, tDy:0, tScaleX:hid?0.85:1, tScaleY:hid?0.85:1, tDRot:0, tTiltX:0, tTiltY:0, tOpMul:hid?0:1,
    tDBlur:0, tDRefr:0, tDGlow:0, tDCR:0, tCrMix:0, tColorMix:0,
    dragDx:0, dragDy:0, dragging:false
  };
});

const hiddenGroups = new Set((SCENE.groups||[]).filter(g=>!g.visible).map(g=>g.id));
let playing = AUTO_PLAY, simTime = 0, targetScrollTime = 0, rangeEnd = null, dampRate = 11, lastNow = performance.now();
const scrollBar = document.getElementById('scroll-bar');
if(SCROLL_TRIGGER){
  const onScroll = () => {
    const sy = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const pct = Math.max(0, Math.min(1, sy / maxS));
    targetScrollTime = pct * SCENE.duration;
    if(scrollBar) scrollBar.style.width = (pct * 100).toFixed(2) + '%';
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();
}
let pointer = { x:0.5, y:0.5, active:false };
let dragInfo = null;
let latestEvaluated = [];

function clientToNorm(cx,cy){
  const r=out.getBoundingClientRect();
  const s=FIT_MODE==='cover'
    ? Math.max(r.width/SCENE.width, r.height/SCENE.height)
    : Math.min(r.width/SCENE.width, r.height/SCENE.height);
  const dw=SCENE.width*s, dh=SCENE.height*s;
  const ox=r.left+(r.width-dw)/2, oy=r.top+(r.height-dh)/2;
  return { x:(cx-ox)/dw, y:(cy-oy)/dh };
}

function findInteractiveOwner(layer){
  let cur = layer;
  let guard = 0;
  while(cur && guard < 10){
    if(cur.interaction && cur.interaction.trigger !== 'none') return cur;
    cur = cur.parentId ? layerById.get(cur.parentId) : null;
    guard++;
  }
  return null;
}

function hitTest(nx,ny,evLayers){
  const px=nx*SCENE.width, py=ny*SCENE.height;
  for(let i=evLayers.length-1;i>=0;i--){
    const l=evLayers[i]; if(!l.visible || l.opacity < 0.02) continue;
    const {cx,cy}=getCenterPx(l,SCENE.width,SCENE.height);
    const rad=-l.rotation*Math.PI/180, dx=px-cx, dy=py-cy;
    const lx=dx*Math.cos(rad)-dy*Math.sin(rad), ly=dx*Math.sin(rad)+dy*Math.cos(rad);
    if(Math.abs(lx)<=Math.max(l.width*0.5,35)&&Math.abs(ly)<=Math.max(l.height*0.5,35)){
      const owner = findInteractiveOwner(layerById.get(l.id));
      if(owner) return owner;
    }
  }
  return null;
}

function runSteps(owner, activeState){
  const steps = (owner.interaction && owner.interaction.steps) || [];
  steps.forEach(st => {
    const exec = () => {
      const targetId = st.targetLayerId === 'self' ? owner.id : st.targetLayerId;
      const targetSt = state[targetId];
      if(st.action === 'toggle-play'){ rangeEnd = null; playing = !playing; }
      else if(st.action === 'play-range'){ simTime = st.fromTime||0; rangeEnd = st.toTime||SCENE.duration; playing = true; }
      else if(st.action === 'open-url' && st.url){ window.open(st.url, '_blank'); }
      else if(st.action === 'switch-page' && st.targetPageId){
        const pg = (SCENE.pages||[]).find(p=>p.id===st.targetPageId);
        if(pg && pg.snapshots){
          const pKind = st.pageTransition || pg.transitionKind || 'magic-move';
          const pDur = Math.max(0.1, st.pageTransitionDuration || pg.transitionDuration || 0.55);
          dampRate = Math.max(2.5, Math.min(40, 6.0 / pDur));
          SCENE.layers.forEach(ly=>{
            const snap = pg.snapshots[ly.id];
            const ls = state[ly.id];
            if(!snap || !ls) return;
            ls.tDx = snap.x - ly.x;
            ls.tDy = snap.y - ly.y;
            ls.tScaleX = snap.width / Math.max(1, ly.width);
            ls.tScaleY = snap.height / Math.max(1, ly.height);
            ls.tDRot = snap.rotation - ly.rotation;
            ls.tTiltX = (snap.tiltX||0) - (ly.tiltX||0);
            ls.tTiltY = (snap.tiltY||0) - (ly.tiltY||0);
            ls.tOpMul = snap.visible ? (snap.opacity / Math.max(0.01, ly.opacity)) : 0;
            if(typeof snap.cornerRadius==='number'){ ls.targetCR=snap.cornerRadius; ls.tCrMix=1; }
            if(pKind === 'instant'){
              ls.dx=ls.tDx; ls.dy=ls.tDy; ls.scaleX=ls.tScaleX; ls.scaleY=ls.tScaleY;
              ls.dRot=ls.tDRot; ls.dTiltX=ls.tTiltX; ls.dTiltY=ls.tTiltY; ls.opMul=ls.tOpMul; ls.crMix=ls.tCrMix;
            } else if(pKind === 'fade'){
              ls.dx=ls.tDx; ls.dy=ls.tDy; ls.scaleX=ls.tScaleX; ls.scaleY=ls.tScaleY; ls.dRot=ls.tDRot;
              ls.opMul=0;
            } else if(pKind === 'slide-left'){
              ls.dx=ls.tDx+0.26; ls.dy=ls.tDy; ls.scaleX=ls.tScaleX; ls.scaleY=ls.tScaleY; ls.dRot=ls.tDRot;
              ls.opMul=0;
            } else if(pKind === 'zoom'){
              ls.dx=ls.tDx; ls.dy=ls.tDy; ls.scaleX=ls.tScaleX*0.84; ls.scaleY=ls.tScaleY*0.84; ls.dRot=ls.tDRot;
              ls.opMul=0;
            }
          });
        }
      }
      else if(st.action === 'show' && targetSt){ targetSt.tOpMul = 1; targetSt.tScaleX = 1; targetSt.tScaleY = 1; }
      else if(st.action === 'hide' && targetSt){ targetSt.tOpMul = 0; targetSt.tScaleX = 0.85; targetSt.tScaleY = 0.85; }
      else if(st.action === 'toggle-visibility' && targetSt){ const sh = targetSt.tOpMul < 0.5; targetSt.tOpMul = sh ? 1 : 0; targetSt.tScaleX = sh ? 1 : 0.85; targetSt.tScaleY = sh ? 1 : 0.85; }
      else if(st.action === 'transform' && targetSt){
        if(activeState){
          targetSt.tDx = st.deltaX||0;
          targetSt.tDy = st.deltaY||0;
          targetSt.tScaleX = st.deltaScaleX??st.deltaScale??1;
          targetSt.tScaleY = st.deltaScaleY??st.deltaScale??1;
          targetSt.tDRot = st.deltaRotation||0;
          targetSt.tOpMul = st.targetOpacity??1;
          targetSt.tDBlur = st.deltaBlur||0;
          targetSt.tDRefr = st.deltaRefraction||0;
          targetSt.tDGlow = st.deltaGlow||0;
          targetSt.tDCR = st.deltaCornerRadius||0;
          if(st.changeCornerRadius){ targetSt.targetCR = st.targetCornerRadius??24; targetSt.tCrMix = 1; }
          if(st.changeColor){ targetSt.targetColor = st.targetColor||'#ec4899'; targetSt.tColorMix = 1; }
        } else {
          targetSt.tDx = 0; targetSt.tDy = 0; targetSt.tScaleX = 1; targetSt.tScaleY = 1; targetSt.tDRot = 0; targetSt.tOpMul = 1;
          targetSt.tDBlur = 0; targetSt.tDRefr = 0; targetSt.tDGlow = 0; targetSt.tDCR = 0; targetSt.tCrMix = 0; targetSt.tColorMix = 0;
        }
      }
    };
    if((st.delay||0) > 0.005) setTimeout(exec, st.delay * 1000);
    else exec();
  });
}

out.addEventListener('pointerdown', e => {
  const n=clientToNorm(e.clientX,e.clientY);
  const owner=hitTest(n.x,n.y,latestEvaluated);
  if(!owner) return;
  const ia=owner.interaction;
  if(ia.trigger==='drag'){
    state[owner.id].dragging=true;
    dragInfo={id:owner.id, axis:ia.dragAxis||'both', springBack:!!ia.dragSpringBack, bounded:!!ia.dragBounded, limX:ia.dragLimitX??0.25, limY:ia.dragLimitY??0.25, startX:n.x, startY:n.y, baseDx:state[owner.id].dragDx, baseDy:state[owner.id].dragDy};
    out.setPointerCapture(e.pointerId);
  } else if(ia.trigger==='click'){
    state[owner.id].toggled = !state[owner.id].toggled;
    runSteps(owner, state[owner.id].toggled);
  }
});

out.addEventListener('pointermove', e => {
  const n=clientToNorm(e.clientX,e.clientY);
  pointer={x:n.x,y:n.y,active:true};
  if(dragInfo){
    const st=state[dragInfo.id];
    if(dragInfo.axis!=='y'){ let v=dragInfo.baseDx+(n.x-dragInfo.startX); if(dragInfo.bounded) v=Math.max(-dragInfo.limX,Math.min(dragInfo.limX,v)); st.dragDx=v; }
    if(dragInfo.axis!=='x'){ let v=dragInfo.baseDy+(n.y-dragInfo.startY); if(dragInfo.bounded) v=Math.max(-dragInfo.limY,Math.min(dragInfo.limY,v)); st.dragDy=v; }
    out.style.cursor='grabbing'; return;
  }
  const owner=hitTest(n.x,n.y,latestEvaluated);
  SCENE.layers.forEach(l=>{
    if(l.interaction && l.interaction.trigger==='hover'){
      const nowH = !!(owner && owner.id===l.id);
      if(nowH !== state[l.id].hovered){
        state[l.id].hovered = nowH;
        runSteps(l, nowH);
      }
    }
  });
  out.style.cursor = owner ? (owner.interaction.trigger==='drag' ? 'grab' : 'pointer') : 'default';
});

out.addEventListener('pointerup', ()=>{
  if(dragInfo){
    const st=state[dragInfo.id];
    st.dragging=false;
    if(dragInfo.springBack){ st.dragDx=0; st.dragDy=0; }
    dragInfo=null;
  }
});

function evalAllLayers(t){
  const evMap = new Map();
  SCENE.layers.forEach(l => {
    const k=l.keyframes||{}, o={...l};
    ['x','y','width','height','rotation','tiltX','tiltY','opacity','cornerRadius','blur','refraction','glow','mergeStrength']
      .forEach(p=>{if(k[p]&&k[p].length) o[p]=sample(k[p],l[p]??0,t);});
    if(l.groupId && hiddenGroups.has(l.groupId)){ o.visible=false; o.opacity=0; }
    const inT=l.inTime??0, outT=l.outTime??SCENE.duration;
    let exBlur=0;
    if(t<inT || t>outT){ o.opacity=0; }
    else {
      const ed=Math.max(0.01,l.enterDuration??0.5), xd=Math.max(0.01,l.exitDuration??0.5);
      if(l.enterAnim&&l.enterAnim!=='none'&&t<inT+ed&&(playing||t>0.001||inT>0)){
        const p=(t-inT)/ed, e=ease(p,l.enterEasing||(l.enterAnim==='pop'?'easeOutBack':'easeOutExpo'));
        if(l.enterAnim==='fade') o.opacity*=e;
        else if(l.enterAnim==='pop'){o.opacity*=Math.min(1,p*2.5);o.width*=Math.max(0.05,e);o.height*=Math.max(0.05,e);}
        else if(l.enterAnim==='slide-up'){o.opacity*=Math.min(1,p*1.8);o.y+=(1-e)*0.08;}
        else if(l.enterAnim==='slide-down'){o.opacity*=Math.min(1,p*1.8);o.y-=(1-e)*0.08;}
        else if(l.enterAnim==='blur'){o.opacity*=e;exBlur+=(1-e)*28;}
        else if(l.enterAnim==='zoom-blur'){o.opacity*=e;const s=1+(1-e)*0.38;o.width*=s;o.height*=s;exBlur+=(1-e)*26;}
        else if(l.enterAnim==='flip'){o.opacity*=Math.min(1,p*2.2);o.tiltY=(o.tiltY||0)+(1-e)*72;o.tiltX=(o.tiltX||0)+(1-e)*14;}
        else if(l.enterAnim==='glitch'){const j=1-e;o.x+=Math.sin(p*47)*j*0.045;o.y+=Math.cos(p*31)*j*0.018;o.opacity*=(p>0.12&&Math.sin(p*60)>-0.65)?Math.min(1,p*2.2):p*0.4;}
      }
      if(l.exitAnim&&l.exitAnim!=='none'&&t>outT-xd){
        const p=(outT-t)/xd, e=ease(p,l.exitEasing||'easeInOut');
        if(l.exitAnim==='fade') o.opacity*=e;
        else if(l.exitAnim==='pop'){o.opacity*=Math.min(1,p*2.2);o.width*=Math.max(0.05,e);o.height*=Math.max(0.05,e);}
        else if(l.exitAnim==='slide-up'){o.opacity*=e;o.y-=(1-e)*0.08;}
        else if(l.exitAnim==='slide-down'){o.opacity*=e;o.y+=(1-e)*0.08;}
        else if(l.exitAnim==='blur'){o.opacity*=e;exBlur+=(1-e)*28;}
        else if(l.exitAnim==='zoom-blur'){o.opacity*=e;const s=1+(1-e)*0.38;o.width*=s;o.height*=s;exBlur+=(1-e)*26;}
        else if(l.exitAnim==='flip'){o.opacity*=Math.min(1,p*2.2);o.tiltY=(o.tiltY||0)-(1-e)*72;o.tiltX=(o.tiltX||0)-(1-e)*14;}
        else if(l.exitAnim==='glitch'){const j=1-e;o.x+=Math.sin(p*47)*j*0.045;o.y+=Math.cos(p*31)*j*0.018;o.opacity*=(p>0.12&&Math.sin(p*60)>-0.65)?Math.min(1,p*2.2):p*0.4;}
      }
    }
    if(exBlur>0) o.blur=(o.blur||0)+exBlur;
    const st=state[l.id];
    o.x+=st.dx; o.y+=st.dy; o.width*=st.scaleX; o.height*=st.scaleY; o.rotation+=st.dRot;
    o.tiltX=(o.tiltX||0)+st.dTiltX; o.tiltY=(o.tiltY||0)+st.dTiltY; o.opacity*=st.opMul;
    if(o.type==='shape'){
      o.blur=Math.max(0,(o.blur||0)+st.dBlur); o.refraction=Math.max(0,Math.min(100,(o.refraction||0)+st.dRefr));
      o.glow=Math.max(0,Math.min(100,(o.glow||0)+st.dGlow));
      o.cornerRadius=st.crMix>0.002 ? Math.max(0,(o.cornerRadius||0)+(st.targetCR-(o.cornerRadius||0))*st.crMix) : Math.max(0,(o.cornerRadius||0)+st.dCR);
      if(st.colorMix>0.002) o.color1=lerpHex(o.color1,st.targetColor,st.colorMix);
    } else if(o.type==='text'||o.type==='svg'){
      o.blur=Math.max(0,(o.blur||0)+st.dBlur); o.refraction=Math.max(0,Math.min(100,(o.refraction||0)+st.dRefr));
      o.glow=Math.max(0,Math.min(100,(o.glow||0)+st.dGlow));
      if(st.colorMix>0.002) o.color=lerpHex(o.color,st.targetColor,st.colorMix);
    } else {
      o.blur=Math.max(0,(o.blur||0)+st.dBlur);
      o.cornerRadius=st.crMix>0.002 ? Math.max(0,(o.cornerRadius||0)+(st.targetCR-(o.cornerRadius||0))*st.crMix) : Math.max(0,(o.cornerRadius||0)+st.dCR);
    }
    evMap.set(l.id, o);
  });

  // Parenting inheritance pass
  const resolved = new Map();
  const resolve = (id, depth=0) => {
    if(resolved.has(id)) return resolved.get(id);
    const cur=evMap.get(id);
    if(!cur.parentId || !evMap.has(cur.parentId) || depth>8){ resolved.set(id,cur); return cur; }
    const pNow=resolve(cur.parentId, depth+1), pBase=layerById.get(cur.parentId);
    const pDx=pNow.x-pBase.x, pDy=pNow.y-pBase.y;
    const sx=pNow.width/Math.max(1,pBase.width), sy=pNow.height/Math.max(1,pBase.height), sc=(sx+sy)*0.5;
    const drDeg=pNow.rotation-pBase.rotation, drRad=drDeg*Math.PI/180;
    const rx=(cur.x-pBase.x)*SCENE.width*sx, ry=(cur.y-pBase.y)*SCENE.height*sy;
    const outL={
      ...cur,
      x:pBase.x+pDx+(rx*Math.cos(drRad)-ry*Math.sin(drRad))/SCENE.width,
      y:pBase.y+pDy+(rx*Math.sin(drRad)+ry*Math.cos(drRad))/SCENE.height,
      width:Math.max(4,cur.width*sx), height:Math.max(4,cur.height*sy),
      rotation:cur.rotation+drDeg,
      opacity:cur.opacity*(pNow.visible?Math.min(1,pNow.opacity/Math.max(0.01,pBase.opacity)):0),
      ...(cur.type==='text'?{fontSize:Math.max(8,cur.fontSize*sc)}:{})
    };
    resolved.set(id, outL); return outL;
  };
  return SCENE.layers.map(l=>resolve(l.id));
}

function drawBg(ctx,t){
  const w=SCENE.width, h=SCENE.height, bg=SCENE.background, bt=bg.animated?t*(bg.speed??1):0;
  ctx.fillStyle=bg.color1; ctx.fillRect(0,0,w,h);
  if(bg.kind==='image'&&bg.imageSrc){
    const img=getImg(bg.imageSrc);
    if(img){const sc=Math.max(w/img.naturalWidth,h/img.naturalHeight);ctx.drawImage(img,(w-img.naturalWidth*sc)/2,(h-img.naturalHeight*sc)/2,img.naturalWidth*sc,img.naturalHeight*sc);}
  } else if(bg.kind==='linear'){
    const rad=((bg.angle+bt*24)*Math.PI)/180, len=Math.hypot(w,h)*0.5;
    const g=ctx.createLinearGradient(w/2-Math.cos(rad)*len,h/2-Math.sin(rad)*len,w/2+Math.cos(rad)*len,h/2+Math.sin(rad)*len);
    g.addColorStop(0,bg.color1); g.addColorStop(0.5,bg.color2); g.addColorStop(1,bg.color3);
    ctx.fillStyle=g; ctx.fillRect(0,0,w,h);
  } else if(bg.kind==='radial'){
    const g=ctx.createRadialGradient(w/2+Math.sin(bt*.9)*w*.08,h/2+Math.cos(bt*.7)*h*.08,0,w/2,h/2,Math.max(w,h)*0.72);
    g.addColorStop(0,bg.color2); g.addColorStop(0.55,bg.color3); g.addColorStop(1,bg.color1);
    ctx.fillStyle=g; ctx.fillRect(0,0,w,h);
  } else if(bg.kind==='aurora'){
    for(let k=0;k<4;k++){
      const yb=h*(0.25+k*0.16)+Math.sin(bt*0.8+k*1.4)*h*0.08;
      const g=ctx.createLinearGradient(0,yb-h*0.28,w,yb+h*0.28);
      g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(0.4,k%2?bg.color3:bg.color2); g.addColorStop(0.7,k%2?bg.color2:bg.color3); g.addColorStop(1,'rgba(0,0,0,0)');
      ctx.globalAlpha=0.52; ctx.fillStyle=g; ctx.beginPath(); ctx.moveTo(0,h);
      for(let x=0;x<=w;x+=w/28) ctx.lineTo(x,yb+Math.sin((x/w)*4.5+bt*(1+k*0.2)+k*1.7)*h*0.11);
      ctx.lineTo(w,h); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha=1;
  } else if(bg.kind==='plasma'||bg.kind==='mesh'){
    [[w*(.22+.08*Math.sin(bt*.8)),h*(.28+.07*Math.cos(bt*.7)),Math.max(w,h)*.56,bg.color2],[w*(.78+.08*Math.cos(bt*.9)),h*(.72+.07*Math.sin(bt*.6)),Math.max(w,h)*.58,bg.color3]]
      .forEach(([bx,by,br,c])=>{const g=ctx.createRadialGradient(bx,by,0,bx,by,br);g.addColorStop(0,c);g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);});
  } else if(bg.kind==='cyber-grid'){
    const hor=h*0.48; ctx.strokeStyle=bg.color2; ctx.lineWidth=1.6; ctx.globalAlpha=0.55; ctx.beginPath();
    for(let i=1;i<=14;i++){const f=((i+(bt*2.2)%1)/14);const y=hor+f*f*(h-hor);ctx.moveTo(0,y);ctx.lineTo(w,y);}
    for(let i=-10;i<=10;i++){ctx.moveTo(w*0.5+i*w*0.04,hor);ctx.lineTo(w*0.5+i*w*0.22,h);}
    ctx.stroke(); ctx.globalAlpha=1;
  } else if(bg.kind==='dots'){
    ctx.globalAlpha=0.45; ctx.fillStyle=bg.color3; const st=Math.round(Math.min(w,h)/22);
    for(let y=st/2;y<h;y+=st) for(let x=st/2;x<w;x+=st){ctx.beginPath();ctx.arc(x,y,2.2+Math.sin((x+y)*0.012+bt*2.4),0,6.283);ctx.fill();}
    ctx.globalAlpha=1;
  }
  if(bg.showGrid&&bg.gridOpacity>0){
    const st=Math.round(Math.min(w,h)/14); ctx.strokeStyle='rgba(255,255,255,'+bg.gridOpacity+')'; ctx.lineWidth=1; ctx.beginPath();
    for(let x=st;x<w;x+=st){ctx.moveTo(x+0.5,0);ctx.lineTo(x+0.5,h);} for(let y=st;y<h;y+=st){ctx.moveTo(0,y+0.5);ctx.lineTo(w,y+0.5);} ctx.stroke();
  }
}

const tmC=document.createElement('canvas'); const tmCtx=tmC.getContext('2d');
function draw2D(ctx,l,mask){
  if(!l.visible || l.opacity<=0.001) return;
  const {cx,cy}=getCenterPx(l,SCENE.width,SCENE.height);
  ctx.save(); ctx.globalAlpha=l.opacity;
  ctx.translate(cx,cy); ctx.rotate(l.rotation*Math.PI/180);
  const tx=(l.tiltX||0)*Math.PI/180, ty=(l.tiltY||0)*Math.PI/180;
  if(Math.abs(tx)>0.002||Math.abs(ty)>0.002){ ctx.transform(Math.max(0.25,Math.cos(ty)),Math.sin(ty)*0.14,Math.sin(tx)*0.14,Math.max(0.25,Math.cos(tx)),0,0); }
  if(!mask&&l.blur>0.2) ctx.filter='blur('+l.blur+'px)';
  if(l.type==='text'){
    const fStr=l.fontWeight+' '+l.fontSize+'px "'+l.fontFamily+'",sans-serif';
    const lines=l.text.split('\\n'), lh=l.fontSize*1.12, sy=-((lines.length-1)*lh)/2;
    if(!mask && l.material==='media-mask'){
      ctx.font=fStr;
      let mw=0; lines.forEach(ln=>{ const w=ctx.measureText(ln).width; if(w>mw) mw=w; });
      const pad=Math.max(24,Math.ceil(l.fontSize*0.25));
      const tw=Math.min(4096,Math.max(128,Math.ceil(Math.max(l.width,mw)+pad*2)));
      const th=Math.min(4096,Math.max(128,Math.ceil(Math.max(l.height,lines.length*lh)+pad*2)));
      if(tmC.width!==tw||tmC.height!==th){ tmC.width=tw; tmC.height=th; }
      tmCtx.save(); tmCtx.globalCompositeOperation='source-over'; tmCtx.clearRect(0,0,tw,th);
      tmCtx.font=fStr; tmCtx.fillStyle='#fff'; tmCtx.textAlign=l.align; tmCtx.textBaseline='middle';
      const ax=l.align==='left'?pad:l.align==='right'?tw-pad:tw*0.5;
      lines.forEach((ln,i)=>tmCtx.fillText(ln,ax,th*0.5+sy+i*lh));
      tmCtx.globalCompositeOperation='source-in';
      const img=getImg(l.maskMediaSrc);
      if(img){ const sc=Math.max(tw/img.naturalWidth,th/img.naturalHeight); tmCtx.drawImage(img,(tw-img.naturalWidth*sc)/2,(th-img.naturalHeight*sc)/2,img.naturalWidth*sc,img.naturalHeight*sc); }
      else { const g=tmCtx.createLinearGradient(0,0,tw,th); g.addColorStop(0,'#38bdf8'); g.addColorStop(0.5,'#818cf8'); g.addColorStop(1,'#ec4899'); tmCtx.fillStyle=g; tmCtx.fillRect(0,0,tw,th); }
      tmCtx.restore();
      if(l.glow>0.5){ctx.shadowColor=l.glowColor;ctx.shadowBlur=l.glow;}
      const ox=l.align==='left'?-pad:l.align==='right'?-(tw-pad):-tw*0.5;
      ctx.drawImage(tmC,ox,-th*0.5,tw,th);
    } else {
      ctx.font=fStr;
      ctx.fillStyle=mask?'#fff':l.color; ctx.textAlign=l.align; ctx.textBaseline='middle';
      if(!mask&&l.glow>0.5){ctx.shadowColor=l.glowColor;ctx.shadowBlur=l.glow;}
      lines.forEach((ln,i)=>ctx.fillText(ln,0,sy+i*lh));
    }
  } else if(l.type==='svg'){
    const img=getImg(l.svgDataUrl);
    if(img){ if(!mask&&l.glow>0.5){ctx.shadowColor=l.glowColor;ctx.shadowBlur=l.glow;} ctx.drawImage(img,-l.width*0.5,-l.height*0.5,l.width,l.height); }
  } else if(l.type==='image'){
    const img=getImg(l.src);
    if(img){
      const hw=l.width*0.5, hh=l.height*0.5, r=Math.min(l.cornerRadius||0,hw,hh);
      ctx.beginPath(); ctx.roundRect(-hw,-hh,l.width,l.height,r); ctx.clip();
      ctx.drawImage(img,-hw,-hh,l.width,l.height);
    }
  }
  ctx.restore();
}

const seoLayerEl = document.getElementById('seo-text-layer');
const seoCamEl = document.getElementById('seo-cam');
const seoNodes = new Map();
if(seoLayerEl){
  seoLayerEl.querySelectorAll('[data-text-id]').forEach(el => seoNodes.set(el.getAttribute('data-text-id'), el));
}
let lastSeoStageTf = '', lastSeoCamTf = '';
function syncTextOverlay(ev, cam, sx, sy){
  if(!seoLayerEl || !seoCamEl || seoNodes.size === 0) return;
  const r = out.getBoundingClientRect();
  const sc = FIT_MODE==='cover'
    ? Math.max(r.width/SCENE.width, r.height/SCENE.height)
    : Math.min(r.width/SCENE.width, r.height/SCENE.height);
  const dw = SCENE.width * sc, dh = SCENE.height * sc;
  const ox = r.left + (r.width - dw) / 2, oy = r.top + (r.height - dh) / 2;
  const stageTf = 'translate('+ox.toFixed(2)+'px,'+oy.toFixed(2)+'px) scale('+sc.toFixed(5)+')';
  if(stageTf !== lastSeoStageTf){ seoLayerEl.style.transform = stageTf; lastSeoStageTf = stageTf; }

  const w = SCENE.width, h = SCENE.height;
  const camTf = 'translate('+(w*0.5+(cam.x||0)*w+sx).toFixed(2)+'px,'+(h*0.5+(cam.y||0)*h+sy).toFixed(2)+'px) rotate('+(cam.rotation||0).toFixed(3)+'deg) scale('+(cam.zoom||1).toFixed(4)+') translate('+(-w*0.5).toFixed(1)+'px,'+(-h*0.5).toFixed(1)+'px)';
  if(camTf !== lastSeoCamTf){ seoCamEl.style.transform = camTf; lastSeoCamTf = camTf; }

  for(let i=0;i<ev.length;i++){
    const l = ev[i];
    if(l.type !== 'text') continue;
    const el = seoNodes.get(l.id);
    if(!el) continue;
    const shown = l.visible && l.opacity > 0.04;
    const vis = shown ? 'visible' : 'hidden';
    if(el.style.visibility !== vis) el.style.visibility = vis;
    if(!shown) continue;
    const {cx,cy} = getCenterPx(l, w, h);
    const alignTx = l.align==='left' ? '0%' : l.align==='right' ? '-100%' : '-50%';
    const tf = 'translate('+alignTx+',-50%) rotate('+l.rotation.toFixed(2)+'deg)';
    const leftStr = cx.toFixed(1)+'px', topStr = cy.toFixed(1)+'px';
    if(el.style.left !== leftStr) el.style.left = leftStr;
    if(el.style.top !== topStr) el.style.top = topStr;
    if(el.style.transform !== tf) el.style.transform = tf;
  }
}

function loop(now){
  const dt=Math.max(0,Math.min(0.05,(now-lastNow)/1000)); lastNow=now;
  if(SCROLL_TRIGGER){
    simTime += (targetScrollTime - simTime) * (1 - Math.exp(-10 * Math.max(dt, 0.001)));
  } else if(playing){
    simTime=Math.max(0,simTime+dt);
    if(rangeEnd!==null && simTime>=rangeEnd){ simTime=rangeEnd; playing=false; rangeEnd=null; }
    else if(simTime>=SCENE.duration){ simTime=simTime%Math.max(0.5,SCENE.duration); }
  }

  const damp=1-Math.exp(-(typeof dampRate==='number'?dampRate:11)*Math.max(dt,0.001));
  SCENE.layers.forEach(l=>{
    const st=state[l.id], ia=l.interaction||{trigger:'none'};
    if(ia.trigger==='drag'){ st.tDx=st.dragDx; st.tDy=st.dragDy; }
    else if(ia.trigger==='cursor-follow'&&pointer.active){ st.tDx=(pointer.x-l.x)*0.35; st.tDy=(pointer.y-l.y)*0.35; }
    if((l.hover3DTilt||0)>0.5){
      if(pointer.active){
        const rx = Math.max(-1, Math.min(1, (pointer.x - l.x) * 3.2));
        const ry = Math.max(-1, Math.min(1, (pointer.y - l.y) * 3.2));
        st.tTiltY = rx * l.hover3DTilt;
        st.tTiltX = -ry * l.hover3DTilt;
      } else { st.tTiltX = 0; st.tTiltY = 0; }
    }
    st.dx+=(st.tDx-st.dx)*damp; st.dy+=(st.tDy-st.dy)*damp;
    st.scaleX+=(st.tScaleX-st.scaleX)*damp; st.scaleY+=(st.tScaleY-st.scaleY)*damp;
    st.dRot+=(st.tDRot-st.dRot)*damp; st.opMul+=(st.tOpMul-st.opMul)*damp;
    st.dTiltX+=(st.tTiltX-st.dTiltX)*damp; st.dTiltY+=(st.tTiltY-st.dTiltY)*damp;
    st.dBlur+=(st.tDBlur-st.dBlur)*damp; st.dRefr+=(st.tDRefr-st.dRefr)*damp;
    st.dGlow+=(st.tDGlow-st.dGlow)*damp; st.dCR+=(st.tDCR-st.dCR)*damp;
    st.crMix+=(st.tCrMix-st.crMix)*damp;
    st.colorMix+=(st.tColorMix-st.colorMix)*damp;
  });

  const w=SCENE.width, h=SCENE.height;
  drawBg(bgCtx,simTime);
  const ev=evalAllLayers(simTime);
  latestEvaluated=ev;

  ev.filter(l=>(((l.type==='text'||l.type==='svg')&&(l.material==='solid'||l.material==='media-mask'))||l.type==='image')&&l.layerOrder==='below').forEach(l=>draw2D(bgCtx,l,false));
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,bgTex); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bgC);
  blurPass(bgTex,fH1,1.4,0); blurPass(fH1.tex,fH2,0,1.4);
  blurPass(fH2.tex,fQ1,1.8,0); blurPass(fQ1.tex,fQ2,0,1.8);
  blurPass(fQ2.tex,fE1,2.0,0); blurPass(fE1.tex,fE2,0,2.0);

  const gts=ev.filter(l=>(l.type==='text'||l.type==='svg')&&l.visible&&(l.material==='liquid-glass'||l.material==='frosted')&&l.opacity>0.002);
  if(gts.length){
    txtCtx.clearRect(0,0,w,h); gts.forEach(l=>draw2D(txtCtx,l,true));
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D,glassTxtTex); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,txtC);
    blurPass(glassTxtTex,fT1,1.8,0); blurPass(fT1.tex,fT2,0,1.8);
  }

  const maskS=ev.find(l=>l.type==='shape'&&l.visible&&l.material==='media-mask'&&l.maskMediaSrc);
  if(maskS){
    const img=getImg(maskS.maskMediaSrc);
    if(img){
      const sc=Math.max(w/img.naturalWidth,h/img.naturalHeight);
      mmCtx.drawImage(img,(w-img.naturalWidth*sc)/2,(h-img.naturalHeight*sc)/2,img.naturalWidth*sc,img.naturalHeight*sc);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,maskMediaTex); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,mmC);
    }
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null); gl.viewport(0,0,w,h); gl.useProgram(mainProg);
  [bgTex,fH2.tex,fQ2.tex,fE2.tex,glassTxtTex,fT2.tex,maskMediaTex].forEach((tx,idx)=>{gl.activeTexture(gl.TEXTURE0+idx);gl.bindTexture(gl.TEXTURE_2D,tx);});
  gl.uniform1i(L.uBgTex,0); gl.uniform1i(L.uBlur1,1); gl.uniform1i(L.uBlur2,2); gl.uniform1i(L.uBlur3,3);
  gl.uniform1i(L.uGlassTextTex,4); gl.uniform1i(L.uGlassTextSoftTex,5); gl.uniform1i(L.uMaskMediaTex,6); gl.uniform1i(L.uHasGlassText,gts.length?1:0);
  const cpS=ev.find(l=>l.type==='shape'&&l.visible&&l.shapeKind==='custom-poly');
  const cpPts=(cpS&&cpS.customPoints&&cpS.customPoints.length)?cpS.customPoints.slice(0,8):[[-0.75,-0.65],[0.8,-0.55],[0.7,0.8],[-0.75,0.65]];
  const cpFlat=new Float32Array(16); cpPts.forEach((pt,pi)=>{cpFlat[pi*2]=pt[0];cpFlat[pi*2+1]=pt[1];});
  gl.uniform1i(L.uCustomPolyCount,cpPts.length); gl.uniform2fv(L.uCustomPolyPts,cpFlat);
  if(gts.length){
    const gt=gts[gts.length-1];
    gl.uniform4f(L.uGlassTextMat0,gt.material==='liquid-glass'?0:1,gt.blur,gt.refraction,gt.chromatic);
    gl.uniform4f(L.uGlassTextMat1,gt.specular,gt.tintOpacity,gt.glow,1.0);
    gl.uniform4f(L.uGlassTextColor,...hexRgb(gt.color),1); gl.uniform4f(L.uGlassTextGlowColor,...hexRgb(gt.glowColor),1);
  }
  gl.uniform2f(L.uResolution,w,h); gl.uniform1f(L.uTime,simTime); gl.uniform3f(L.uPost,SCENE.post.grain,SCENE.post.vignette,SCENE.post.chromatic); gl.uniform3f(L.uPost2,SCENE.post.ripple||0,SCENE.post.wave||0,SCENE.post.bloom||0);

  const sh=ev.filter(l=>l.type==='shape'&&l.visible&&l.opacity>0.002).slice(0,20);
  gl.uniform1i(L.uShapeCount,sh.length);
  const g0=new Float32Array(80),g1=new Float32Array(80),g2=new Float32Array(80),m0=new Float32Array(80),m1=new Float32Array(80),m2=new Float32Array(80),c1=new Float32Array(80),c2=new Float32Array(80),gc=new Float32Array(80),sc=new Float32Array(80);
  sh.forEach((s,i)=>{
    const o=i*4, {cx,cy}=getCenterPx(s,w,h);
    g0.set([cx,cy,s.width*.5,s.height*.5],o); g1.set([s.rotation*Math.PI/180,s.cornerRadius,KIND[s.shapeKind]||0,s.sides],o);
    g2.set([s.innerRatio,s.mergeGroup,s.mergeStrength,s.opacity],o); m0.set([MAT[s.material]||0,s.blur,s.refraction,s.chromatic],o);
    m1.set([s.thickness,s.specular,s.tintOpacity,s.gradientAngle*Math.PI/180],o); m2.set([s.glow,s.strokeWidth,(s.tiltX||0)*Math.PI/180,(s.tiltY||0)*Math.PI/180],o);
    c1.set([...hexRgb(s.color1),1],o); c2.set([...hexRgb(s.color2),1],o); gc.set([...hexRgb(s.glowColor),1],o); sc.set([...hexRgb(s.strokeColor),1],o);
  });
  gl.uniform4fv(L.uGeom0,g0); gl.uniform4fv(L.uGeom1,g1); gl.uniform4fv(L.uGeom2,g2);
  gl.uniform4fv(L.uMat0,m0); gl.uniform4fv(L.uMat1,m1); gl.uniform4fv(L.uMat2,m2);
  gl.uniform4fv(L.uColor1,c1); gl.uniform4fv(L.uColor2,c2); gl.uniform4fv(L.uGlowColor,gc); gl.uniform4fv(L.uStrokeColor,sc);
  gl.drawArrays(gl.TRIANGLES,0,3);

  const cam=SCENE.camera||{zoom:1,x:0,y:0,rotation:0,shake:0};
  const shA=(cam.shake||0)/100*18;
  const sx=shA>0.05?Math.sin(simTime*29.3)*Math.cos(simTime*13.7)*shA:0;
  const sy=shA>0.05?Math.cos(simTime*23.1)*Math.sin(simTime*17.9)*shA:0;
  outCtx.save(); outCtx.fillStyle=SCENE.background.color1||'#05060b'; outCtx.fillRect(0,0,w,h);
  outCtx.translate(w*0.5+(cam.x||0)*w+sx, h*0.5+(cam.y||0)*h+sy);
  outCtx.rotate(((cam.rotation||0)*Math.PI)/180);
  outCtx.scale(cam.zoom||1, cam.zoom||1);
  outCtx.translate(-w*0.5,-h*0.5);
  outCtx.drawImage(glC,0,0);
  ev.filter(l=>(((l.type==='text'||l.type==='svg')&&(l.material==='solid'||l.material==='media-mask'))||l.type==='image')&&l.layerOrder==='above').forEach(l=>draw2D(outCtx,l,false));
  outCtx.restore();
  syncTextOverlay(ev, cam, sx, sy);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script>
</body>
</html>`;
}

/**
 * Generates a drop-in React / Next.js ('use client') TypeScript component!
 */
export function generateReactComponent(
  scene: SceneState,
  config?: Partial<SiteExportConfig>
): string {
  const html = generateStandaloneHTML(scene, config);
  const escapedHtml = JSON.stringify(html);
  return `'use client';
import React from 'react';

export interface LiquidSceneProps {
  className?: string;
  style?: React.CSSProperties;
  height?: string | number;
}

const SCENE_HTML = ${escapedHtml};

export const LiquidScene: React.FC<LiquidSceneProps> = ({
  className,
  style,
  height = '100vh',
}) => {
  return (
    <iframe
      title=${JSON.stringify(config?.title || scene.name || 'Liquid Scene')}
      srcDoc={SCENE_HTML}
      className={className}
      style={{
        width: '100%',
        height,
        border: 'none',
        display: 'block',
        ...style,
      }}
      allow="autoplay; fullscreen"
    />
  );
};

export default LiquidScene;
`;
}

/**
 * Packages a complete ready-to-deploy Website ZIP archive (index.html + LiquidScene.tsx + project.liquid.json + README.md)
 */
export async function exportWebsiteZip(
  scene: SceneState,
  config?: Partial<SiteExportConfig>
): Promise<void> {
  const zip = new JSZip();
  const html = generateStandaloneHTML(scene, config);
  const tsx = generateReactComponent(scene, config);
  const projectJson = JSON.stringify(scene, null, 2);
  const readme = `# ${config?.title || scene.name || 'Liquid Studio Site'}

Built with **Liquid Studio v4** (WebGL2 SDF + Dual Kawase Liquid Glass + Interactive Site Builder).

## Files Included
- \`index.html\` — Standalone interactive website. Upload straight to GitHub Pages, Netlify, or Vercel!
- \`LiquidScene.tsx\` — Drop-in React / Next.js component (\`'use client'\`).
- \`project.liquid.json\` — Editable project source file (open back in Liquid Studio anytime).

## Quick Deploy
1. Drag & drop \`index.html\` into [Netlify Drop](https://app.netlify.com/drop), or push to GitHub Pages.
2. In React / Next.js: copy \`LiquidScene.tsx\` into \`components/\` and render \`<LiquidScene />\`.
`;

  zip.file('index.html', html);
  zip.file('LiquidScene.tsx', tsx);
  zip.file('project.liquid.json', projectJson);
  zip.file('README.md', readme);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug = (scene.name || 'liquid-site').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  a.download = `${slug}-website.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
}
