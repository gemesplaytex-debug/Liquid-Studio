import {
  createDefaultStep,
  DEFAULT_INTERACTION,
  Layer,
  LayerGroup,
} from '../types';
import { createDefaultShape, createDefaultText, nextId } from './presets';

export interface SiteBlockTemplate {
  id: string;
  name: string;
  category: 'window' | 'navigation' | 'card' | 'control';
  description: string;
  color: string;
  build: () => { group: LayerGroup; layers: Layer[] };
}

export const SITE_BUILDER_BLOCKS: SiteBlockTemplate[] = [
  {
    id: 'glass-modal-window',
    name: 'Стеклянное окно с текстом + кнопка',
    category: 'window',
    description: 'Кнопка открывает стеклянное модальное окно с текстом, крестик ✕ закрывает его',
    color: '#6366f1',
    build: () => {
      const gid = nextId('grp');
      const modalId = nextId('modal_bg');
      const openBtnId = nextId('open_btn');
      const closeBtnId = nextId('close_btn');

      const group: LayerGroup = {
        id: gid,
        name: 'Окно: Модалка + Текст',
        color: '#6366f1',
        collapsed: false,
        visible: true,
      };

      const openBtn = createDefaultShape('capsule');
      openBtn.id = openBtnId;
      openBtn.groupId = gid;
      openBtn.name = 'Кнопка «Открыть окно»';
      openBtn.x = 0.5;
      openBtn.y = 0.82;
      openBtn.width = 300;
      openBtn.height = 70;
      openBtn.color1 = '#6366f1';
      openBtn.blur = 14;
      openBtn.mergeGroup = 0;
      openBtn.hover3DTilt = 14;
      openBtn.interaction = {
        ...DEFAULT_INTERACTION,
        trigger: 'click',
        steps: [
          {
            ...createDefaultStep(nextId('st')),
            targetLayerId: modalId,
            action: 'toggle-visibility',
          },
        ],
      };

      const openBtnTxt = createDefaultText();
      openBtnTxt.id = nextId('open_txt');
      openBtnTxt.groupId = gid;
      openBtnTxt.parentId = openBtnId;
      openBtnTxt.name = 'Надпись «Открыть окно»';
      openBtnTxt.x = 0.5;
      openBtnTxt.y = 0.82;
      openBtnTxt.width = 260;
      openBtnTxt.height = 36;
      openBtnTxt.text = 'ОТКРЫТЬ ОКНО';
      openBtnTxt.fontFamily = 'Manrope';
      openBtnTxt.fontSize = 20;
      openBtnTxt.fontWeight = 800;
      openBtnTxt.material = 'solid';
      openBtnTxt.blur = 0;
      openBtnTxt.glow = 0;
      openBtnTxt.layerOrder = 'above';

      const modalBg = createDefaultShape('squircle');
      modalBg.id = modalId;
      modalBg.groupId = gid;
      modalBg.name = 'Фон модального окна';
      modalBg.hiddenInitially = false;
      modalBg.x = 0.5;
      modalBg.y = 0.45;
      modalBg.width = 620;
      modalBg.height = 360;
      modalBg.cornerRadius = 42;
      modalBg.blur = 24;
      modalBg.refraction = 55;
      modalBg.chromatic = 38;
      modalBg.tintOpacity = 0.16;
      modalBg.color1 = '#1e1b4b';
      modalBg.strokeWidth = 1.5;
      modalBg.mergeGroup = 0;
      modalBg.hover3DTilt = 10;

      const modalTitle = createDefaultText();
      modalTitle.id = nextId('modal_title');
      modalTitle.groupId = gid;
      modalTitle.parentId = modalId;
      modalTitle.name = 'Заголовок окна';
      modalTitle.x = 0.5;
      modalTitle.y = 0.36;
      modalTitle.width = 520;
      modalTitle.height = 64;
      modalTitle.text = 'LIQUID GLASS WINDOW';
      modalTitle.fontFamily = 'Unbounded';
      modalTitle.fontSize = 34;
      modalTitle.fontWeight = 800;
      modalTitle.material = 'solid';
      modalTitle.blur = 0;
      modalTitle.glow = 8;
      modalTitle.layerOrder = 'above';

      const modalBody = createDefaultText();
      modalBody.id = nextId('modal_body');
      modalBody.groupId = gid;
      modalBody.parentId = modalId;
      modalBody.name = 'Текст описания окна';
      modalBody.x = 0.5;
      modalBody.y = 0.49;
      modalBody.width = 520;
      modalBody.height = 110;
      modalBody.text = 'Нажми ✕ чтобы скрыть окно,\nили нажми на кнопку снизу.';
      modalBody.fontFamily = 'Inter';
      modalBody.fontSize = 24;
      modalBody.fontWeight = 500;
      modalBody.color = '#cbd5e1';
      modalBody.material = 'solid';
      modalBody.blur = 0;
      modalBody.glow = 0;
      modalBody.layerOrder = 'above';

      const closeBtn = createDefaultShape('circle');
      closeBtn.id = closeBtnId;
      closeBtn.groupId = gid;
      closeBtn.parentId = modalId;
      closeBtn.name = 'Кнопка закрытия ✕';
      closeBtn.x = 0.68;
      closeBtn.y = 0.31;
      closeBtn.width = 48;
      closeBtn.height = 48;
      closeBtn.color1 = '#ef4444';
      closeBtn.tintOpacity = 0.25;
      closeBtn.blur = 10;
      closeBtn.mergeGroup = 0;
      closeBtn.interaction = {
        ...DEFAULT_INTERACTION,
        trigger: 'click',
        steps: [
          {
            ...createDefaultStep(nextId('st')),
            targetLayerId: modalId,
            action: 'hide',
          },
        ],
      };

      const closeTxt = createDefaultText();
      closeTxt.id = nextId('close_txt');
      closeTxt.groupId = gid;
      closeTxt.parentId = closeBtnId;
      closeTxt.name = 'Символ ✕';
      closeTxt.x = 0.68;
      closeTxt.y = 0.31;
      closeTxt.width = 40;
      closeTxt.height = 40;
      closeTxt.text = '✕';
      closeTxt.fontFamily = 'Inter';
      closeTxt.fontSize = 22;
      closeTxt.fontWeight = 700;
      closeTxt.material = 'solid';
      closeTxt.blur = 0;
      closeTxt.glow = 0;
      closeTxt.layerOrder = 'above';

      return {
        group,
        layers: [openBtn, openBtnTxt, modalBg, modalTitle, modalBody, closeBtn, closeTxt],
      };
    },
  },
  {
    id: 'glass-3d-card',
    name: '3D Карточка (Hover Tilt + Glow)',
    category: 'card',
    description: 'Стеклянная карточка, которая наклоняется в 3D за мышкой и вспыхивает при наведении',
    color: '#38bdf8',
    build: () => {
      const gid = nextId('grp');
      const cardId = nextId('card3d');
      const group: LayerGroup = {
        id: gid,
        name: 'Окно: 3D Карточка',
        color: '#38bdf8',
        collapsed: false,
        visible: true,
      };

      const card = createDefaultShape('squircle');
      card.id = cardId;
      card.groupId = gid;
      card.name = '3D Glass Card';
      card.x = 0.5;
      card.y = 0.5;
      card.width = 460;
      card.height = 300;
      card.cornerRadius = 40;
      card.blur = 18;
      card.refraction = 65;
      card.chromatic = 50;
      card.specular = 95;
      card.hover3DTilt = 24;
      card.mergeGroup = 0;
      card.interaction = {
        ...DEFAULT_INTERACTION,
        trigger: 'hover',
        steps: [
          {
            ...createDefaultStep(nextId('st')),
            targetLayerId: 'self',
            action: 'transform',
            deltaX: 0,
            deltaY: -0.015,
            deltaScaleX: 1.06,
            deltaScaleY: 1.06,
            deltaRotation: 0,
            changeColor: true,
            targetColor: '#38bdf8',
            deltaGlow: 40,
            deltaBlur: -6,
          },
        ],
      };

      const title = createDefaultText();
      title.id = nextId('c3d_t');
      title.groupId = gid;
      title.parentId = cardId;
      title.name = 'Заголовок карточки';
      title.x = 0.5;
      title.y = 0.45;
      title.width = 380;
      title.height = 60;
      title.text = '3D LIQUID CARD';
      title.fontFamily = 'Unbounded';
      title.fontSize = 32;
      title.fontWeight = 800;
      title.material = 'solid';
      title.blur = 0;
      title.glow = 10;
      title.layerOrder = 'above';

      const sub = createDefaultText();
      sub.id = nextId('c3d_s');
      sub.groupId = gid;
      sub.parentId = cardId;
      sub.name = 'Подзаголовок карточки';
      sub.x = 0.5;
      sub.y = 0.56;
      sub.width = 380;
      sub.height = 48;
      sub.text = 'Наведи курсор — работает 3D Tilt';
      sub.fontFamily = 'Inter';
      sub.fontSize = 20;
      sub.fontWeight = 500;
      sub.color = '#cbd5e1';
      sub.material = 'solid';
      sub.blur = 0;
      sub.glow = 0;
      sub.layerOrder = 'above';

      return { group, layers: [card, title, sub] };
    },
  },
  {
    id: 'glass-navbar',
    name: 'Стеклянный Navbar (Шапка сайта)',
    category: 'navigation',
    description: 'Плавающая стеклянная капсула-навигация сверху экрана с меню',
    color: '#a855f7',
    build: () => {
      const gid = nextId('grp');
      const navId = nextId('nav');
      const group: LayerGroup = {
        id: gid,
        name: 'Окно: Навигация',
        color: '#a855f7',
        collapsed: false,
        visible: true,
      };

      const bar = createDefaultShape('capsule');
      bar.id = navId;
      bar.groupId = gid;
      bar.name = 'Navbar Glass Pill';
      bar.x = 0.5;
      bar.y = 0.09;
      bar.width = 900;
      bar.height = 68;
      bar.material = 'frosted';
      bar.blur = 20;
      bar.tintOpacity = 0.1;
      bar.color1 = '#ffffff';
      bar.mergeGroup = 0;

      const txt = createDefaultText();
      txt.id = nextId('nav_txt');
      txt.groupId = gid;
      txt.parentId = navId;
      txt.name = 'Пункты меню';
      txt.x = 0.5;
      txt.y = 0.09;
      txt.width = 820;
      txt.height = 36;
      txt.text = 'BRAND        ПРОДУКТ        ГАЛЕРЕЯ        КОНТАКТЫ';
      txt.fontFamily = 'Space Grotesk';
      txt.fontSize = 18;
      txt.fontWeight = 700;
      txt.letterSpacing = 2;
      txt.material = 'solid';
      txt.blur = 0;
      txt.glow = 0;
      txt.layerOrder = 'above';

      return { group, layers: [bar, txt] };
    },
  },
  {
    id: 'liquid-slider-x',
    name: 'Слайдер-ползунок (Drag X + Лимит)',
    category: 'control',
    description: 'Перетаскиваемый стеклянный ползунок, ограниченный строго по оси X внутри трека',
    color: '#ec4899',
    build: () => {
      const gid = nextId('grp');
      const knobId = nextId('knob');
      const group: LayerGroup = {
        id: gid,
        name: 'Окно: Слайдер X',
        color: '#ec4899',
        collapsed: false,
        visible: true,
      };

      const track = createDefaultShape('capsule');
      track.id = nextId('track');
      track.groupId = gid;
      track.name = 'Трек слайдера';
      track.x = 0.5;
      track.y = 0.72;
      track.width = 520;
      track.height = 84;
      track.material = 'frosted';
      track.blur = 14;
      track.tintOpacity = 0.12;
      track.color1 = '#1e293b';
      track.mergeGroup = 0;

      const knob = createDefaultShape('capsule');
      knob.id = knobId;
      knob.groupId = gid;
      knob.name = 'Ползунок (Тащи по X)';
      knob.x = 0.5;
      knob.y = 0.72;
      knob.width = 180;
      knob.height = 68;
      knob.material = 'liquid-glass';
      knob.color1 = '#ec4899';
      knob.blur = 8;
      knob.refraction = 74;
      knob.specular = 96;
      knob.mergeGroup = 1;
      knob.mergeStrength = 60;
      knob.interaction = {
        ...DEFAULT_INTERACTION,
        trigger: 'drag',
        dragAxis: 'x',
        dragBounded: true,
        dragLimitX: 0.11,
        dragLimitY: 0,
        dragSpringBack: false,
      };

      const lbl = createDefaultText();
      lbl.id = nextId('knob_lbl');
      lbl.groupId = gid;
      lbl.parentId = knobId;
      lbl.name = 'Стрелки ⇄';
      lbl.x = 0.5;
      lbl.y = 0.72;
      lbl.width = 140;
      lbl.height = 36;
      lbl.text = '← SLIDE →';
      lbl.fontFamily = 'JetBrains Mono';
      lbl.fontSize = 18;
      lbl.fontWeight = 700;
      lbl.material = 'solid';
      lbl.blur = 0;
      lbl.glow = 0;
      lbl.layerOrder = 'above';

      return { group, layers: [track, knob, lbl] };
    },
  },
];
