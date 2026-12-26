export type QualityChoice = 'auto' | 'lite' | 'balanced' | 'high';
export type QualityPreset = 'lite' | 'balanced' | 'high';

export interface QualityProfile {
  readonly preset: QualityPreset;
  readonly antialias: boolean;
  readonly pixelCap: number;
  readonly maxDpr: number;
  readonly minScale: number;
  readonly shadows: 'off' | 'low' | 'high';
  readonly anisotropy: number;
  readonly roadScale: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly cameraFar: number;
  readonly carLodNear: number;
  readonly carLodFar: number;
  readonly trackCacheSize: number;
  readonly terrainSegs: number;
  readonly bloom: boolean;
}

export const QUALITY_PRESETS: Record<QualityPreset, QualityProfile> = {
  lite: {
    preset: 'lite',
    antialias: false,
    pixelCap: 960 * 540,
    maxDpr: 1,
    minScale: 0.45,
    shadows: 'off',
    anisotropy: 1,
    roadScale: 1,
    fogNear: 150,
    fogFar: 820,
    cameraFar: 1050,
    carLodNear: 42,
    carLodFar: 54,
    trackCacheSize: 1,
    terrainSegs: 60,
    bloom: false,
  },
  balanced: {
    preset: 'balanced',
    antialias: true,
    pixelCap: 1280 * 720,
    maxDpr: 1.25,
    minScale: 0.5,
    shadows: 'low',
    anisotropy: 2,
    roadScale: 1,
    fogNear: 185,
    fogFar: 960,
    cameraFar: 1300,
    carLodNear: 68,
    carLodFar: 80,
    trackCacheSize: 1,
    terrainSegs: 76,
    bloom: true,
  },
  high: {
    preset: 'high',
    antialias: true,
    pixelCap: 2560 * 1440,
    maxDpr: 2,
    minScale: 0.55,
    shadows: 'high',
    anisotropy: 8,
    roadScale: 2,
    fogNear: 200,
    fogFar: 1100,
    cameraFar: 1800,
    carLodNear: 90,
    carLodFar: 105,
    trackCacheSize: 2,
    terrainSegs: 104,
    bloom: true,
  },
};

const STORAGE_KEY = 'rollingstart.quality';

let cachedAutoPreset: QualityPreset | undefined;

function probeGpu(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return 'software';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return gpu;
  } catch {
    return '';
  }
}

export function detectAutoPreset(): QualityPreset {
  if (cachedAutoPreset) return cachedAutoPreset;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const cores = nav?.hardwareConcurrency ?? 8;
  const mem = nav?.deviceMemory ?? 8;
  const gpu = typeof document !== 'undefined' ? probeGpu() : '';

  const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  const isChromeOs = /\bCrOS\b/i.test(ua);
  const isWeakGpu = /Intel.*(UHD|HD Graphics|Celeron|Pentium|Atom|GMA)|Mali|PowerVR|VideoCore|Adreno\s*[23456]\d\d/i.test(gpu);
  const isIris = /Intel.*Iris/i.test(gpu);

  if (isSoftware || isChromeOs || (mem <= 4 && cores <= 4) || (isWeakGpu && mem <= 4)) {
    cachedAutoPreset = 'lite';
  } else if (isWeakGpu || isIris || cores <= 4 || mem <= 6) {
    cachedAutoPreset = 'balanced';
  } else {
    cachedAutoPreset = 'high';
  }
  return cachedAutoPreset;
}

export function readQualityChoice(): QualityChoice {
  try {
    const urlPreset = new URLSearchParams(location.search).get('quality');
    if (urlPreset === 'lite' || urlPreset === 'balanced' || urlPreset === 'high' || urlPreset === 'auto') {
      return urlPreset;
    }
  } catch { /* ignore */ }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'lite' || saved === 'balanced' || saved === 'high' || saved === 'auto') {
      return saved;
    }
  } catch { /* ignore */ }
  return 'auto';
}

export function saveQualityChoice(choice: QualityChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch { /* ignore */ }
}

export function resolveQuality(choice: QualityChoice): QualityProfile {
  const preset = choice === 'auto' ? detectAutoPreset() : choice;
  return QUALITY_PRESETS[preset];
}

let currentChoice: QualityChoice = readQualityChoice();
let currentProfile: QualityProfile = resolveQuality(currentChoice);

export function activeQualityChoice(): QualityChoice {
  return currentChoice;
}

export function activeQuality(): QualityProfile {
  return currentProfile;
}

export function setQualityChoice(choice: QualityChoice): QualityProfile {
  currentChoice = choice;
  currentProfile = resolveQuality(choice);
  saveQualityChoice(choice);
  return currentProfile;
}

export function formatQualityLabel(choice: QualityChoice): string {
  const names: Record<QualityPreset, string> = {
    lite: 'Lite',
    balanced: 'Balanced',
    high: 'High',
  };
  if (choice === 'auto') return `Auto (${names[detectAutoPreset()]})`;
  return names[choice];
}
