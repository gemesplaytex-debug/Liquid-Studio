export type ShapeKind =
  | 'rect'
  | 'circle'
  | 'capsule'
  | 'polygon'
  | 'star'
  | 'squircle'
  | 'ring'
  | 'heart'
  | 'diamond'
  | 'blob'
  | 'custom-poly'; // Editable freeform vector shape (Pen / Points)

export type MaterialKind = 'liquid-glass' | 'frosted' | 'gradient' | 'solid' | 'media-mask';
export type TextMaterialKind = 'solid' | 'liquid-glass' | 'frosted' | 'media-mask';

export type EasingKind =
  | 'linear'
  | 'easeInOut'
  | 'easeOutExpo'
  | 'easeOutBack'
  | 'spring'
  | 'custom';

export type EnterExitAnim =
  | 'none'
  | 'fade'
  | 'pop'
  | 'slide-up'
  | 'slide-down'
  | 'blur'
  | 'zoom-blur'
  | 'flip'
  | 'glitch';

export type AnimatableProp =
  | 'x'
  | 'y'
  | 'width'
  | 'height'
  | 'rotation'
  | 'tiltX'
  | 'tiltY'
  | 'opacity'
  | 'cornerRadius'
  | 'blur'
  | 'refraction'
  | 'glow'
  | 'mergeStrength';

export interface Keyframe {
  id: string;
  time: number;
  value: number;
  easing: EasingKind;
  bezier?: [number, number, number, number];
}

export type KeyframeMap = Partial<Record<AnimatableProp, Keyframe[]>>;

export type InteractionTrigger = 'none' | 'click' | 'hover' | 'drag' | 'cursor-follow';
export type DragAxis = 'both' | 'x' | 'y';
export type StepActionKind =
  | 'transform'
  | 'show'
  | 'hide'
  | 'toggle-visibility'
  | 'switch-page' // Magic Move transition to another Page/Artboard!
  | 'toggle-play'
  | 'play-range'
  | 'open-url';

export interface InteractionStep {
  id: string;
  targetLayerId: string;
  delay: number;
  action: StepActionKind;
  deltaX: number;
  deltaY: number;
  deltaScale: number;
  deltaScaleX: number;
  deltaScaleY: number;
  deltaRotation: number;
  targetOpacity: number;
  changeColor: boolean;
  targetColor: string;
  changeCornerRadius?: boolean;
  targetCornerRadius?: number;
  deltaBlur: number;
  deltaRefraction: number;
  deltaGlow: number;
  deltaCornerRadius: number;
  targetPageId?: string; // for switch-page
  pageTransition?: PageTransitionKind;
  pageTransitionDuration?: number;
  fromTime: number;
  toTime: number;
  url: string;
}

export interface LayerInteraction {
  trigger: InteractionTrigger;
  dragAxis: DragAxis;
  dragSpringBack: boolean;
  dragBounded: boolean;
  dragLimitX: number;
  dragLimitY: number;
  steps: InteractionStep[];
}

export function createDefaultStep(id = 'step_1'): InteractionStep {
  return {
    id,
    targetLayerId: 'self',
    delay: 0,
    action: 'transform',
    deltaX: 0.1,
    deltaY: 0,
    deltaScale: 1,
    deltaScaleX: 1.08,
    deltaScaleY: 1.08,
    deltaRotation: 0,
    targetOpacity: 1,
    changeColor: false,
    targetColor: '#3b82f6',
    changeCornerRadius: false,
    targetCornerRadius: 24,
    deltaBlur: 0,
    deltaRefraction: 0,
    deltaGlow: 0,
    deltaCornerRadius: 0,
    targetPageId: '',
    fromTime: 0,
    toTime: 2,
    url: 'https://github.com',
  };
}

export const DEFAULT_INTERACTION: LayerInteraction = {
  trigger: 'none',
  dragAxis: 'both',
  dragSpringBack: false,
  dragBounded: false,
  dragLimitX: 0.25,
  dragLimitY: 0.25,
  steps: [createDefaultStep('step_default')],
};

export interface LayerGroup {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
  visible: boolean;
}

export interface BaseLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  hiddenInitially?: boolean;
  groupId?: string | null;
  parentId: string | null;
  inTime: number;
  outTime: number | null;
  enterAnim: EnterExitAnim;
  enterDuration: number;
  enterEasing?: EasingKind;
  exitAnim: EnterExitAnim;
  exitDuration: number;
  exitEasing?: EasingKind;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  width: number;
  height: number;
  rotation: number;
  tiltX?: number;
  tiltY?: number;
  hover3DTilt?: number;
  opacity: number;
  audioScale?: number;
  audioGlow?: number;
  audioRefraction?: number;
  keyframes: KeyframeMap;
  interaction: LayerInteraction;
}

export interface ShapeLayer extends BaseLayer {
  type: 'shape';
  shapeKind: ShapeKind;
  material: MaterialKind;
  color1: string;
  color2: string;
  gradientAngle: number;
  cornerRadius: number;
  sides: number;
  innerRatio: number;
  // Editable freeform polygon points (normalized -1..1 relative to halfW/halfH, up to 8 points)
  customPoints?: Array<[number, number]>;
  // Clipping mask media (plays video or displays image inside the shape & merged metaballs!)
  maskMediaType?: 'image' | 'video';
  maskMediaSrc?: string;
  blur: number;
  refraction: number;
  chromatic: number;
  thickness: number;
  specular: number;
  tintOpacity: number;
  glow: number;
  glowColor: string;
  strokeWidth: number;
  strokeColor: string;
  mergeGroup: number;
  mergeStrength: number;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  letterSpacing: number;
  color: string;
  material: TextMaterialKind;
  maskMediaType?: 'image' | 'video';
  maskMediaSrc?: string;
  blur: number;
  refraction: number;
  chromatic: number;
  specular: number;
  tintOpacity: number;
  glow: number;
  glowColor: string;
  layerOrder: 'below' | 'above';
  align: 'left' | 'center' | 'right';
}

export interface SvgLayer extends BaseLayer {
  type: 'svg';
  svgDataUrl: string;
  material: TextMaterialKind;
  color: string;
  blur: number;
  refraction: number;
  chromatic: number;
  specular: number;
  tintOpacity: number;
  glow: number;
  glowColor: string;
  layerOrder: 'below' | 'above';
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  src: string;
  cornerRadius: number;
  blur: number;
  layerOrder: 'below' | 'above';
}

export interface VideoLayer extends BaseLayer {
  type: 'video';
  src: string;
  cornerRadius: number;
  blur: number;
  layerOrder: 'below' | 'above';
  trimStart: number;
  playbackRate: number;
  muted: boolean;
  loop: boolean;
}

export type Layer = ShapeLayer | TextLayer | SvgLayer | ImageLayer | VideoLayer;

export type BackgroundKind =
  | 'mesh'
  | 'aurora'
  | 'plasma'
  | 'cyber-grid'
  | 'dots'
  | 'linear'
  | 'radial'
  | 'solid'
  | 'image'
  | 'video';

export interface SceneBackground {
  kind: BackgroundKind;
  color1: string;
  color2: string;
  color3: string;
  angle: number;
  animated: boolean;
  speed: number;
  showGrid: boolean;
  gridOpacity: number;
  imageSrc?: string;
  videoSrc?: string;
}

export interface CameraState {
  zoom: number; // 0.3..4.0
  x: number; // -1..1 pan offset
  y: number; // -1..1 pan offset
  rotation: number; // -180..180 deg
  shake: number; // 0..100 constant cinematic handheld shake
  audioShake: number; // 0..100 bass-reactive camera impact shake!
}

export const DEFAULT_CAMERA: CameraState = {
  zoom: 1,
  x: 0,
  y: 0,
  rotation: 0,
  shake: 0,
  audioShake: 0,
};

export interface PostEffects {
  grain: number;
  vignette: number;
  chromatic: number;
  motionBlur: number; // 0..100 sub-frame motion blur shutter!
  ripple?: number;    // 0..100 concentric water ripple distortion
  wave?: number;      // 0..100 liquid wave distortion
  bloom?: number;     // 0..100 scene highlight glow (bloom)
}

export interface PageLayerSnapshot {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  tiltX: number;
  tiltY: number;
  opacity: number;
  visible: boolean;
  cornerRadius?: number;
}

export type PageTransitionKind = 'magic-move' | 'fade' | 'slide-left' | 'zoom' | 'instant';

export interface ScenePage {
  id: string;
  name: string;
  transitionKind?: PageTransitionKind;
  transitionDuration?: number; // seconds (0.15..2.0)
  // Magic Move state overrides for each layer on this page
  snapshots: Record<string, PageLayerSnapshot>;
}

export interface CanvasPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export interface SiteExportConfig {
  title: string;
  description: string;
  fitMode: 'cover' | 'contain';
  autoPlayTimeline: boolean;
  scrollTrigger: boolean;
  scrollHeightVh: number;
  showScrollProgress: boolean;
  showWatermarkBadge: boolean;
  accessibleTextOverlay?: boolean;
}

export const DEFAULT_SITE_CONFIG: SiteExportConfig = {
  title: 'Liquid Studio Site',
  description: 'Interactive Liquid Glass & Motion Website built with Liquid Studio',
  fitMode: 'cover',
  autoPlayTimeline: true,
  scrollTrigger: false,
  scrollHeightVh: 400,
  showScrollProgress: true,
  showWatermarkBadge: false,
  accessibleTextOverlay: true,
};

export interface SceneState {
  name: string;
  width: number;
  height: number;
  duration: number;
  fps: number;
  background: SceneBackground;
  camera: CameraState;
  post: PostEffects;
  groups: LayerGroup[];
  layers: Layer[];
  pages: ScenePage[];
  activePageId: string;
  siteConfig?: SiteExportConfig;
}

export const FONT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'Unbounded', label: 'Unbounded (Display / Кириллица)' },
  { value: 'Onest', label: 'Onest (Modern Sans / Кириллица)' },
  { value: 'Golos Text', label: 'Golos Text (Editorial UI / Кириллица)' },
  { value: 'Syne', label: 'Syne (Avant-Garde Display)' },
  { value: 'Montserrat', label: 'Montserrat (Геометрика / Кир.)' },
  { value: 'Manrope', label: 'Manrope (Modern UI / Кир.)' },
  { value: 'Inter', label: 'Inter (Clean UI / Кир.)' },
  { value: 'Space Grotesk', label: 'Space Grotesk (Tech)' },
  { value: 'Outfit', label: 'Outfit (Rounded Modern)' },
  { value: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans (SaaS)' },
  { value: 'Russo One', label: 'Russo One (Bold / Кир.)' },
  { value: 'Dela Gothic One', label: 'Dela Gothic One (Ultra Bold / Кир.)' },
  { value: 'Rubik Mono One', label: 'Rubik Mono One (Chunky / Кир.)' },
  { value: 'Oswald', label: 'Oswald (Condensed / Кир.)' },
  { value: 'Bebas Neue', label: 'Bebas Neue (Poster)' },
  { value: 'Playfair Display', label: 'Playfair Display (Serif / Кир.)' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono (Code / Кир.)' },
  { value: 'Press Start 2P', label: 'Press Start 2P (Pixel / Кир.)' },
];

export const CANVAS_PRESETS: CanvasPreset[] = [
  { id: 'fhd', label: '1920×1080 (Full HD)', width: 1920, height: 1080 },
  { id: 'shorts', label: '1080×1920 (Shorts / Reels)', width: 1080, height: 1920 },
  { id: 'yt', label: '1280×720 (YouTube Preview)', width: 1280, height: 720 },
  { id: 'web', label: '1440×900 (Web Hero)', width: 1440, height: 900 },
  { id: 'sq', label: '1080×1080 (Square)', width: 1080, height: 1080 },
];
