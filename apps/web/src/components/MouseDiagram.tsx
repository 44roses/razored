import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { StandardMouseButtonId } from '@razored/core';

export type MouseShellFamily =
  | 'viper-v2'
  | 'viper-mini'
  | 'viper-v3'
  | 'deathadder-v2'
  | 'deathadder-v3'
  | 'basilisk'
  | 'naga'
  | 'orochi'
  | 'lancehead';

export function detectMouseShell(modelName: string): MouseShellFamily {
  const m = modelName.toLowerCase();
  if (/viper\s*v[34]/.test(m)) return 'viper-v3';
  if (/viper\s*mini|cobra/.test(m)) return 'viper-mini';
  if (/viper/.test(m)) return 'viper-v2';
  if (/deathadder\s*v[34]/.test(m)) return 'deathadder-v3';
  if (/deathadder|mamba|pro click(?!.*mini)/.test(m)) return 'deathadder-v2';
  if (/basilisk|imperator/.test(m)) return 'basilisk';
  if (/naga/.test(m)) return 'naga';
  if (/orochi|atheris|pro click mini/.test(m)) return 'orochi';
  if (/lancehead|taipan|diamondback|ouroboros|abyssus/.test(m)) return 'lancehead';
  return 'viper-v2';
}

export const SHELL_FAMILY_LABEL: Record<MouseShellFamily, string> = {
  'viper-v2': 'Viper Symmetrical',
  'viper-mini': 'Viper Mini / Cobra',
  'viper-v3': 'Viper V3 / V4 Pro',
  'deathadder-v2': 'DeathAdder Ergonomic',
  'deathadder-v3': 'DeathAdder V3 / V4 Pro',
  basilisk: 'Basilisk Sculpted',
  naga: 'Naga MMO',
  orochi: 'Orochi Compact',
  lancehead: 'Lancehead Symmetrical',
};

interface AnchorPoint {
  x: number;
  y: number;
}

interface ShellSpec {
  body: string;
  lmb: string;
  rmb: string;
  /** Subtle palm / rear hump divider or wing seam accent */
  seam?: string;
  /** Decorative extra shape (e.g. Basilisk thumb wing crease, Naga ring shelf) */
  extra?: string;
  /** Outer body highlight rim paths (left & right studio reflections) */
  rimLeft: string;
  rimRight: string;
  /** Rear hump subtle specular contour */
  palmSheen: string;
  /** Wheel recess frame */
  wheelBay: { x: number; y: number; w: number; h: number; rx: number };
  /** Scroll wheel dimensions */
  wheel: { x: number; y: number; w: number; h: number; rx: number };
  /** Status LED dot position */
  led: { cx: number; cy: number; r: number } | null;
  /** Decorative top DPI / profile button(s) behind wheel */
  topButtons: Array<{ x: number; y: number; w: number; h: number; rx: number }>;
  /** Left side buttons: M5 (forward/front) and M4 (back/rear) */
  side5: string;
  side4: string;
  /** Optional subtle side button grooves / Sniper paddle accent */
  extraSide?: string;
  /** Button callout anchor points inside 240x340 SVG viewBox */
  anchors: Record<StandardMouseButtonId, AnchorPoint>;
}

const SHELL_SPECS: Record<MouseShellFamily, ShellSpec> = {
  // Viper V2 Pro / Viper / Viper Ultimate / Viper 8K — matched 1:1 to top-down silhouette:
  // Wide flared front trigger lips, central U-notch around wheel bay, sharp chevron V-wing seam,
  // clean sculpted waist pinch, wider rounded rear palm flare, tiny LED below wheel, zero top DPI buttons.
  'viper-v2': {
    body:
      'M103 25 L106 39 C110 42 130 42 134 39 L137 25 ' +
      'C154 25 169 27 177 35 C185 43 189 60 189 80 ' +
      'C189 104 182 128 181 156 C180 184 191 206 193 234 ' +
      'C195 276 168 314 120 314 C72 314 45 276 47 234 ' +
      'C49 206 60 184 59 156 C58 128 51 104 51 80 ' +
      'C51 60 55 43 63 35 C71 27 86 25 103 25 Z',
    lmb:
      'M102 26 C86 26 72 28 64 36 C56 44 52 60 52 80 ' +
      'C52 90 53 100 55 108 L101 134 C106 134 108 130 108 123 ' +
      'L108 43 C108 37 106 30 102 26 Z',
    rmb:
      'M138 26 C154 26 168 28 176 36 C184 44 188 60 188 80 ' +
      'C188 90 187 100 185 108 L139 134 C134 134 132 130 132 123 ' +
      'L132 43 C132 37 134 30 138 26 Z',
    seam: 'M54 110 L102 137 C110 140 130 140 138 137 L186 110 M103 138 C110 144 130 144 137 138',
    rimLeft: 'M57 56 C54 98 64 142 62 178 C60 208 51 232 55 260',
    rimRight: 'M183 56 C186 98 176 142 178 178 C180 208 189 232 185 260',
    palmSheen: 'M103 25 C60 30 47 120 47 234 C47 276 72 314 120 314 C168 314 193 276 193 234 C193 120 180 30 137 25 Z',
    wheelBay: { x: 109, y: 40, w: 22, h: 89, rx: 10 },
    wheel: { x: 112.5, y: 43, w: 15, h: 48, rx: 6.5 },
    led: { cx: 120, cy: 107, r: 2.2 },
    topButtons: [],
    side5: 'M51.5 112 C48.5 113 47.5 118 48 125 L49 138 C49.5 142 51.5 144 54 144 L55.5 143 L53.5 112 Z',
    side4: 'M54 149 L51 150 C48.5 151 48 155 48.5 163 L50 176 C50.5 180 53 183 56 183 L57.5 182 L56 149 Z',
    anchors: {
      1: { x: 82, y: 66 },
      2: { x: 160, y: 50 },
      3: { x: 127, y: 67 },
      4: { x: 49, y: 166 },
      5: { x: 48, y: 128 },
      9: { x: 127, y: 50 },
      10: { x: 127, y: 83 },
    },
  },

  // Viper Mini / Viper Mini SE / Cobra / Cobra Pro / Cobra HyperSpeed
  'viper-mini': {
    body:
      'M105 38 L108 49 C112 52 128 52 132 49 L135 38 ' +
      'C152 38 167 39 174 46 C181 54 183 70 183 92 ' +
      'C183 116 177 136 176 160 C175 184 184 206 185 232 ' +
      'C186 270 164 304 120 304 C76 304 54 270 55 232 ' +
      'C56 206 65 184 64 160 C63 136 57 116 57 92 ' +
      'C57 70 59 54 66 46 C73 39 88 38 105 38 Z',
    lmb:
      'M104 39 C88 39 74 40 67 47 C60 54 58 70 58 92 ' +
      'C58 102 59 111 61 119 L104 142 C108 142 109 138 109 132 ' +
      'L109 53 C109 48 107 43 104 39 Z',
    rmb:
      'M136 39 C152 39 166 40 173 47 C180 54 182 70 182 92 ' +
      'C182 102 181 111 179 119 L136 142 C132 142 131 138 131 132 ' +
      'L131 53 C131 48 133 43 136 39 Z',
    seam: 'M60 121 L104 144 C111 148 129 148 136 144 L180 121',
    rimLeft: 'M62 66 C60 108 69 148 67 180 C65 208 58 232 62 256',
    rimRight: 'M178 66 C180 108 171 148 173 180 C175 208 182 232 178 256',
    palmSheen: 'M86 196 C98 184 142 184 154 196 C164 220 162 260 120 286 C78 260 76 220 86 196 Z',
    wheelBay: { x: 110, y: 50, w: 20, h: 78, rx: 9 },
    wheel: { x: 113, y: 53, w: 14, h: 44, rx: 6 },
    led: { cx: 120, cy: 136, r: 2.1 },
    topButtons: [{ x: 115.5, y: 105, w: 9, h: 17, rx: 4 }],
    side5: 'M58 118 C54.5 119 53.5 124 54 131 L55 144 C55.5 148 57.5 150 60 150 L61.5 149 L60 118 Z',
    side4: 'M60.5 153 L57.5 154 C55 155 54.5 160 55 167 L56.5 180 C57 184 59.5 187 62 187 L64 186 L62.5 153 Z',
    anchors: {
      1: { x: 84, y: 74 },
      2: { x: 158, y: 58 },
      3: { x: 126, y: 75 },
      4: { x: 56, y: 170 },
      5: { x: 55, y: 134 },
      9: { x: 126, y: 59 },
      10: { x: 126, y: 91 },
    },
  },

  // Viper V3 / V4 Pro — flatter modern flanks, broad flat-curved nose, clean straight horizontal split seam
  'viper-v3': {
    body:
      'M105 22 L107 31 C111 33 129 33 133 31 L135 22 ' +
      'C156 22 174 26 182 37 C189 48 190 74 190 108 ' +
      'C190 144 189 178 191 218 C193 266 168 316 120 316 ' +
      'C72 316 47 266 49 218 C51 178 50 144 50 108 ' +
      'C50 74 51 48 58 37 C66 26 84 22 105 22 Z',
    lmb:
      'M104 23 C84 23 67 27 59 38 C52 49 51 74 51 108 ' +
      'L51 130 C72 134 92 136 108 136 L108 38 C108 32 106 27 104 23 Z',
    rmb:
      'M136 23 C156 23 173 27 181 38 C188 49 189 74 189 108 ' +
      'L189 130 C168 134 148 136 132 136 L132 38 C132 32 134 27 136 23 Z',
    seam: 'M51 132 C74 136 96 138 120 138 C144 138 166 136 189 132',
    rimLeft: 'M57 52 C55 104 56 154 55 196 C54 226 56 254 62 272',
    rimRight: 'M183 52 C185 104 184 154 185 196 C186 226 184 254 178 272',
    palmSheen: 'M78 182 C94 170 146 170 162 182 C172 214 166 272 120 298 C74 272 68 214 78 182 Z',
    wheelBay: { x: 109, y: 34, w: 22, h: 98, rx: 10 },
    wheel: { x: 112.5, y: 40, w: 15, h: 48, rx: 6.5 },
    led: { cx: 120, cy: 108, r: 2.2 },
    topButtons: [],
    side5: 'M49.5 118 C45.5 119 45 124 45 132 L45 148 C45 153 47 155 50 155 L52 154 L51.5 118 Z',
    side4: 'M51 160 L48 161 C45.5 162 45 167 45 174 L45 190 C45 195 47 198 50 198 L52 197 L52 160 Z',
    anchors: {
      1: { x: 80, y: 66 },
      2: { x: 162, y: 48 },
      3: { x: 127, y: 64 },
      4: { x: 46, y: 179 },
      5: { x: 46, y: 136 },
      9: { x: 127, y: 48 },
      10: { x: 127, y: 80 },
    },
  },

  // DeathAdder V2 / V2 Pro / Essential / Elite / Mamba / Pro Click — classic asymmetric ergonomic flare
  'deathadder-v2': {
    body:
      'M103 20 L106 32 C110 35 128 35 132 32 L135 20 ' +
      'C160 20 183 32 190 56 C197 80 197 122 193 166 ' +
      'C190 204 188 242 180 274 C172 304 148 316 119 316 ' +
      'C84 316 62 296 58 260 C55 232 54 202 52 168 ' +
      'C49 124 41 90 46 58 C51 32 76 20 103 20 Z',
    lmb:
      'M102 21 C76 21 52 33 47 59 C43 84 47 110 51 132 ' +
      'L106 138 C108 138 109 134 109 128 L109 36 C109 30 106 25 102 21 Z',
    rmb:
      'M136 21 C160 21 182 33 189 57 C195 79 196 106 194 134 ' +
      'L132 138 C130 138 129 134 129 128 L129 36 C129 30 132 25 136 21 Z',
    seam: 'M50 134 C76 139 98 140 120 140 C145 140 170 138 194 135',
    rimLeft: 'M54 50 C48 92 58 148 60 196 C62 232 64 260 72 280',
    rimRight: 'M182 50 C190 96 188 156 182 210 C178 244 172 268 164 282',
    palmSheen: 'M84 186 C102 174 148 176 164 192 C172 224 162 276 118 298 C80 274 74 222 84 186 Z',
    wheelBay: { x: 109, y: 34, w: 20, h: 102, rx: 9 },
    wheel: { x: 112, y: 40, w: 14, h: 48, rx: 6 },
    led: { cx: 119, cy: 132, r: 2.0 },
    topButtons: [
      { x: 114.5, y: 94, w: 9, h: 13, rx: 3.5 },
      { x: 114.5, y: 111, w: 9, h: 13, rx: 3.5 },
    ],
    side5: 'M48.5 110 C44 111 43 116 44 125 L46 142 C46.5 147 49 149 52 149 L54 148 L51.5 110 Z',
    side4: 'M51 153 L48 154 C45.5 155 45 160 46 168 L48 184 C48.5 189 51 192 54 192 L56 191 L53.5 153 Z',
    anchors: {
      1: { x: 78, y: 66 },
      2: { x: 162, y: 48 },
      3: { x: 126, y: 64 },
      4: { x: 48, y: 172 },
      5: { x: 45, y: 130 },
      9: { x: 126, y: 48 },
      10: { x: 126, y: 80 },
    },
  },

  // DeathAdder V3 / V3 Pro / V4 Pro — modern refined ergo, cleaner split nose, seamless back, no top DPI buttons
  'deathadder-v3': {
    body:
      'M103 21 L106 31 C110 33 128 33 132 31 L135 21 ' +
      'C160 22 183 34 190 58 C196 84 196 126 192 172 ' +
      'C188 214 185 250 176 280 C166 306 145 316 118 316 ' +
      'C84 316 62 298 58 262 C55 234 55 202 53 166 ' +
      'C50 124 44 92 48 60 C52 34 76 21 103 21 Z',
    lmb:
      'M102 22 C76 22 53 35 49 61 C45 84 48 110 51 130 ' +
      'L108 134 L108 35 C108 30 105 25 102 22 Z',
    rmb:
      'M136 22 C160 22 182 35 189 59 C194 82 195 108 193 132 ' +
      'L130 134 L130 35 C130 30 133 25 136 22 Z',
    seam: 'M51 132 C76 136 98 136 119 136 C144 136 170 135 193 133',
    rimLeft: 'M55 52 C51 94 59 150 61 198 C63 234 65 262 74 282',
    rimRight: 'M182 52 C190 98 188 158 180 212 C175 246 168 270 160 284',
    palmSheen: 'M84 184 C102 172 148 174 162 190 C172 224 162 276 118 298 C80 274 74 222 84 184 Z',
    wheelBay: { x: 109, y: 34, w: 20, h: 92, rx: 9 },
    wheel: { x: 112, y: 40, w: 14, h: 48, rx: 6 },
    led: { cx: 119, cy: 108, r: 2.2 },
    topButtons: [],
    side5: 'M49 114 C44.5 115 44 120 45 128 L46.5 144 C47 149 49.5 151 52.5 151 L54.5 150 L52 114 Z',
    side4: 'M51.5 156 L48.5 157 C46 158 45.5 163 46.5 170 L48.5 186 C49 191 51.5 194 54.5 194 L56.5 193 L54 156 Z',
    anchors: {
      1: { x: 78, y: 66 },
      2: { x: 162, y: 48 },
      3: { x: 126, y: 64 },
      4: { x: 48, y: 175 },
      5: { x: 46, y: 132 },
      9: { x: 126, y: 48 },
      10: { x: 126, y: 80 },
    },
  },

  // Basilisk V2 / V3 / V3 Pro / 35K / Ultimate / Imperator — sculpted ergo + left thumb wing rest
  basilisk: {
    body:
      'M108 22 L111 32 C115 35 133 35 137 32 L140 22 ' +
      'C166 24 186 42 191 72 C196 108 195 156 191 206 ' +
      'C188 248 182 280 166 300 C152 314 138 318 122 318 ' +
      'C94 318 70 298 64 268 C60 250 58 236 50 224 ' +
      'C38 210 31 202 33 188 C36 174 52 164 56 130 ' +
      'C59 102 52 68 58 46 C64 26 86 20 108 22 Z',
    lmb:
      'M107 23 C86 21 65 27 59 47 C54 66 56 88 57 110 ' +
      'L56 132 C76 136 96 138 112 138 L112 36 C112 31 110 26 107 23 Z',
    rmb:
      'M141 23 C165 25 185 43 190 73 C194 94 195 114 194 136 ' +
      'L136 138 L136 36 C136 31 138 26 141 23 Z',
    seam: 'M56 134 C80 138 102 140 124 140 C148 140 172 139 194 136',
    extra: 'M55 168 C42 178 37 192 41 206 C45 220 57 230 62 244',
    rimLeft: 'M62 56 C58 96 63 142 62 184 C61 218 68 258 80 282',
    rimRight: 'M184 62 C190 108 188 164 182 218 C178 254 170 280 158 294',
    palmSheen: 'M90 190 C108 176 152 178 168 194 C176 226 166 276 126 298 C92 276 80 228 90 190 Z',
    wheelBay: { x: 114, y: 34, w: 20, h: 102, rx: 9 },
    wheel: { x: 117, y: 40, w: 14, h: 48, rx: 6 },
    led: { cx: 124, cy: 132, r: 2.0 },
    topButtons: [
      { x: 119.5, y: 95, w: 9, h: 13, rx: 3 },
      { x: 119.5, y: 112, w: 9, h: 12, rx: 3 },
    ],
    side5: 'M54.5 110 C50 111 49.5 116 50.5 123 L51.5 135 C52 139 54.5 141 57.5 141 L59 140 L57 110 Z',
    side4: 'M55 145 L51.5 146 C49 147 48.5 152 49.5 158 L50.5 168 C51 172 53.5 174 56.5 174 L58 173 L57 145 Z',
    extraSide: 'M52 88 L46.5 92 L45.5 105 L52 109 Z',
    anchors: {
      1: { x: 84, y: 68 },
      2: { x: 164, y: 50 },
      3: { x: 131, y: 64 },
      4: { x: 50, y: 159 },
      5: { x: 51, y: 126 },
      9: { x: 131, y: 48 },
      10: { x: 131, y: 80 },
    },
  },

  // Naga (all versions) — wider squat MMO ergonomic with prominent right-side ring-finger shelf
  naga: {
    body:
      'M100 28 L103 38 C107 40 125 40 129 38 L132 28 ' +
      'C160 28 184 44 196 74 C206 102 210 144 204 192 ' +
      'C198 238 190 272 172 294 C154 312 134 316 114 314 ' +
      'C76 310 52 284 48 242 C44 202 44 154 46 110 ' +
      'C48 64 66 28 100 28 Z',
    lmb:
      'M99 29 C68 29 50 64 47 108 L47 134 C66 138 88 140 104 140 L104 42 C104 37 102 32 99 29 Z',
    rmb:
      'M133 29 C158 30 180 45 190 74 C194 94 195 116 193 136 ' +
      'L128 140 L128 42 C128 37 130 32 133 29 Z',
    seam: 'M47 136 C74 140 96 142 116 142 C142 142 168 140 193 136 M174 74 C188 124 188 214 166 280',
    rimLeft: 'M54 62 C50 112 52 176 56 230 C59 262 68 282 82 296',
    rimRight: 'M190 80 C200 124 198 182 188 234 C182 262 174 278 164 290',
    palmSheen: 'M78 186 C96 172 142 174 158 190 C166 226 156 276 114 298 C76 274 68 224 78 186 Z',
    wheelBay: { x: 106, y: 40, w: 20, h: 98, rx: 9 },
    wheel: { x: 109, y: 46, w: 14, h: 46, rx: 6 },
    led: { cx: 116, cy: 134, r: 2.0 },
    topButtons: [
      { x: 111.5, y: 98, w: 9, h: 12, rx: 3 },
      { x: 111.5, y: 114, w: 9, h: 12, rx: 3 },
    ],
    side5: 'M45 124 C40.5 125 40 130 40.5 137 L41 151 C41.5 156 44 158 47 158 L48 157 L47 124 Z',
    side4: 'M47 162 L44 163 C41.5 164 41 169 41.5 176 L42.5 190 C43 195 45.5 198 48.5 198 L50 197 L48.5 162 Z',
    anchors: {
      1: { x: 74, y: 72 },
      2: { x: 162, y: 54 },
      3: { x: 123, y: 69 },
      4: { x: 43, y: 180 },
      5: { x: 42, y: 141 },
      9: { x: 123, y: 53 },
      10: { x: 123, y: 85 },
    },
  },

  // Orochi V2 / Atheris / Pro Click Mini — compact symmetrical egg silhouette
  orochi: {
    body:
      'M105 46 L108 55 C112 57 128 57 132 55 L135 46 ' +
      'C164 50 186 80 188 134 C190 190 182 238 168 268 ' +
      'C154 294 138 302 120 302 C102 302 86 294 72 268 ' +
      'C58 238 50 190 52 134 C54 80 76 50 105 46 Z',
    lmb:
      'M104 47 C77 51 55 81 53 134 L53 148 C74 152 94 154 110 154 L110 59 C110 54 107 50 104 47 Z',
    rmb:
      'M136 47 C163 51 185 81 187 134 L187 148 C166 152 146 154 130 154 L130 59 C130 54 133 50 136 47 Z',
    seam: 'M53 150 C76 154 98 156 120 156 C142 156 164 154 187 150',
    rimLeft: 'M62 86 C56 130 58 186 68 232 C74 258 84 274 96 284',
    rimRight: 'M178 86 C184 130 182 186 172 232 C166 258 156 274 144 284',
    palmSheen: 'M84 196 C98 184 142 184 156 196 C164 222 156 262 120 282 C84 262 76 222 84 196 Z',
    wheelBay: { x: 110, y: 58, w: 20, h: 90, rx: 9 },
    wheel: { x: 113, y: 63, w: 14, h: 42, rx: 6 },
    led: { cx: 120, cy: 140, r: 2.1 },
    topButtons: [{ x: 115.5, y: 114, w: 9, h: 17, rx: 4.5 }],
    side5: 'M52 132 C48 133 47 138 47.5 145 L48.5 159 C49 163 51.5 165 54 165 L55.5 164 L54 132 Z',
    side4: 'M54 169 L51 170 C48.5 171 48 176 48.5 183 L50 197 C50.5 201 53 204 55.5 204 L57.5 203 L56 169 Z',
    anchors: {
      1: { x: 82, y: 88 },
      2: { x: 158, y: 68 },
      3: { x: 127, y: 84 },
      4: { x: 51, y: 186 },
      5: { x: 50, y: 148 },
      9: { x: 127, y: 69 },
      10: { x: 127, y: 100 },
    },
  },

  // Lancehead / Taipan / Diamondback / Ouroboros / Abyssus — angular faceted classic symmetrical
  lancehead: {
    body:
      'M103 24 L106 36 C110 38 130 38 134 36 L137 24 ' +
      'L172 30 C186 40 190 62 188 94 L182 152 ' +
      'C186 196 192 226 188 262 C182 298 156 314 120 314 ' +
      'C84 314 58 298 52 262 C48 226 54 196 58 152 ' +
      'L52 94 C50 62 54 40 68 30 Z',
    lmb:
      'M102 25 L69 31 C56 41 52 62 53 94 L56 122 L106 138 L108 134 L108 39 Z',
    rmb:
      'M138 25 L171 31 C184 41 188 62 187 94 L184 122 L134 138 L132 134 L132 39 Z',
    seam: 'M56 124 L104 142 C112 146 128 146 136 142 L184 124',
    rimLeft: 'M58 58 L64 148 L58 252',
    rimRight: 'M182 58 L176 148 L182 252',
    palmSheen: 'M86 188 L120 174 L154 188 L162 258 L120 296 L78 258 Z',
    wheelBay: { x: 109, y: 38, w: 22, h: 98, rx: 9 },
    wheel: { x: 112.5, y: 43, w: 15, h: 46, rx: 6.5 },
    led: { cx: 120, cy: 132, r: 2.0 },
    topButtons: [
      { x: 115.5, y: 95, w: 9, h: 13, rx: 3 },
      { x: 115.5, y: 112, w: 9, h: 12, rx: 3 },
    ],
    side5: 'M54 114 C50 115 49 120 50 128 L52 142 C52.5 146 55 148 58 148 L59 147 L57 114 Z',
    side4: 'M57 152 L54 153 C51.5 154 51 159 52 167 L54 181 C54.5 185 57 188 60 188 L61 187 L59 152 Z',
    anchors: {
      1: { x: 82, y: 68 },
      2: { x: 158, y: 52 },
      3: { x: 127, y: 66 },
      4: { x: 53, y: 170 },
      5: { x: 51, y: 131 },
      9: { x: 127, y: 50 },
      10: { x: 127, y: 82 },
    },
  },
};

const LEFT_BUTTONS: StandardMouseButtonId[] = [1, 5, 4];
const RIGHT_BUTTONS: StandardMouseButtonId[] = [2, 9, 3, 10];
const ALL_BUTTONS: StandardMouseButtonId[] = [1, 2, 3, 5, 4, 9, 10];

interface LeaderSegment {
  id: StandardMouseButtonId;
  ax: number;
  ay: number;
  lx: number;
  ly: number;
  elbowX: number;
}

interface MouseDiagramProps {
  shell: MouseShellFamily;
  selectedButton: StandardMouseButtonId;
  onSelect: (id: StandardMouseButtonId) => void;
  ledColor?: string;
  getButtonTitle: (id: StandardMouseButtonId) => string;
  getButtonAction: (id: StandardMouseButtonId) => string;
  isButtonModified?: (id: StandardMouseButtonId) => boolean;
  footer?: ReactNode;
}

export function MouseDiagram({
  shell,
  selectedButton,
  onSelect,
  ledColor = '#22c55e',
  getButtonTitle,
  getButtonAction,
  isButtonModified,
  footer,
}: MouseDiagramProps) {
  const spec = SHELL_SPECS[shell];
  const [hoveredBtn, setHoveredBtn] = useState<StandardMouseButtonId | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const labelDotRefs = useRef<Partial<Record<StandardMouseButtonId, HTMLSpanElement | null>>>({});
  const [overlaySize, setOverlaySize] = useState({ w: 0, h: 0 });
  const [leaders, setLeaders] = useState<LeaderSegment[]>([]);

  const recomputeLeaders = useCallback(() => {
    const stage = stageRef.current;
    const svg = svgRef.current;
    if (!stage || !svg) return;

    const stageRect = stage.getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    if (stageRect.width < 10 || svgRect.width < 10) return;

    setOverlaySize({ w: stageRect.width, h: stageRect.height });

    const scaleX = svgRect.width / 240;
    const scaleY = svgRect.height / 340;
    const next: LeaderSegment[] = [];

    for (const id of ALL_BUTTONS) {
      const dotEl = labelDotRefs.current[id];
      if (!dotEl) continue;
      const dotRect = dotEl.getBoundingClientRect();
      const anchor = spec.anchors[id];
      const ax = svgRect.left - stageRect.left + anchor.x * scaleX;
      const ay = svgRect.top - stageRect.top + anchor.y * scaleY;
      const lx = dotRect.left - stageRect.left + dotRect.width / 2;
      const ly = dotRect.top - stageRect.top + dotRect.height / 2;

      const isLeft = LEFT_BUTTONS.includes(id);
      const dy = Math.abs(ly - ay);
      const maxSlant = Math.min(dy * 0.95, Math.abs(lx - ax) * 0.55, 34);
      const elbowX = isLeft ? ax - maxSlant : ax + maxSlant;

      next.push({ id, ax, ay, lx, ly, elbowX });
    }

    setLeaders(next);
  }, [spec]);

  useLayoutEffect(() => {
    recomputeLeaders();
    const stage = stageRef.current;
    if (!stage) return;

    const ro = new ResizeObserver(() => {
      recomputeLeaders();
    });
    ro.observe(stage);
    const raf = requestAnimationFrame(recomputeLeaders);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [recomputeLeaders, shell]);

  const activeId = hoveredBtn ?? selectedButton;

  const isHighlighted = (id: StandardMouseButtonId) => selectedButton === id || hoveredBtn === id;
  const isMod = (id: StandardMouseButtonId) => isButtonModified?.(id) ?? false;

  const zoneOverlayFill = (id: StandardMouseButtonId) => {
    if (selectedButton === id) return 'rgba(34, 197, 94, 0.22)';
    if (hoveredBtn === id) return 'rgba(34, 197, 94, 0.12)';
    return 'transparent';
  };
  const zoneOverlayStroke = (id: StandardMouseButtonId) => {
    if (selectedButton === id) return 'rgba(74, 222, 128, 0.9)';
    if (hoveredBtn === id) return 'rgba(74, 222, 128, 0.55)';
    return 'rgba(255, 255, 255, 0.08)';
  };

  const renderCalloutItem = (id: StandardMouseButtonId, side: 'left' | 'right') => {
    const selected = selectedButton === id;
    const hovered = hoveredBtn === id;
    const modified = isMod(id);
    const isLeft = side === 'left';

    return (
      <button
        key={id}
        type="button"
        onClick={() => onSelect(id)}
        onMouseEnter={() => setHoveredBtn(id)}
        onMouseLeave={() => setHoveredBtn((prev) => (prev === id ? null : prev))}
        onFocus={() => setHoveredBtn(id)}
        onBlur={() => setHoveredBtn((prev) => (prev === id ? null : prev))}
        className={`group relative flex w-full items-center gap-3 rounded-xl px-2.5 py-2 transition-colors duration-150 ${
          isLeft ? 'flex-row justify-end text-right' : 'flex-row-reverse justify-end text-left'
        } ${
          selected
            ? 'bg-emerald-500/10 ring-1 ring-emerald-500/35'
            : hovered
              ? 'bg-zinc-900/80'
              : 'hover:bg-zinc-900/50'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div
            className={`text-[10px] font-medium uppercase tracking-wider transition-colors ${
              selected ? 'text-emerald-300/80' : 'text-zinc-500 group-hover:text-zinc-400'
            }`}
          >
            {getButtonTitle(id)}
          </div>
          <div
            className={`mt-0.5 text-[13px] font-medium leading-snug transition-colors ${
              selected || modified
                ? 'text-emerald-400'
                : hovered
                  ? 'text-white'
                  : 'text-zinc-200'
            }`}
          >
            {getButtonAction(id)}
          </div>
        </div>
        <span
          ref={(el) => {
            labelDotRefs.current[id] = el;
          }}
          className={`h-2 w-2 shrink-0 rounded-full transition-all duration-150 ${
            selected
              ? 'scale-110 bg-emerald-400 shadow-[0_0_8px_#22c55e]'
              : hovered
                ? 'bg-emerald-300'
                : modified
                  ? 'bg-emerald-500/80'
                  : 'bg-zinc-600'
          }`}
        />
      </button>
    );
  };

  return (
    <div className="flex flex-col items-center">
      {/* Desktop Synapse-style 3-column callout stage with angled leader lines */}
      <div
        ref={stageRef}
        className="relative hidden w-full items-center justify-center sm:grid sm:grid-cols-[minmax(0,1fr)_220px_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_240px_minmax(0,1fr)] gap-3 md:gap-6 py-2"
      >
        {/* Crisp SVG Leader Lines Layer */}
        {overlaySize.w > 0 && overlaySize.h > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible"
            viewBox={`0 0 ${overlaySize.w} ${overlaySize.h}`}
          >
            {leaders.map((seg) => {
              const selected = selectedButton === seg.id;
              const hovered = hoveredBtn === seg.id;
              const active = selected || hovered;
              const modified = isMod(seg.id);
              const stroke = selected
                ? '#22c55e'
                : hovered
                  ? '#86efac'
                  : modified
                    ? 'rgba(34, 197, 94, 0.5)'
                    : 'rgba(113, 113, 122, 0.45)';
              return (
                <g key={seg.id}>
                  <polyline
                    points={`${seg.ax},${seg.ay} ${seg.elbowX},${seg.ly} ${seg.lx},${seg.ly}`}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={active ? 1.5 : 1}
                    strokeLinejoin="round"
                  />
                  {selected && (
                    <circle
                      cx={seg.ax}
                      cy={seg.ay}
                      r={6.5}
                      fill="rgba(34, 197, 94, 0.2)"
                      stroke="rgba(34, 197, 94, 0.55)"
                      strokeWidth={1}
                    />
                  )}
                  <circle
                    cx={seg.ax}
                    cy={seg.ay}
                    r={active ? 3.4 : 2.5}
                    fill={
                      selected
                        ? '#4ade80'
                        : hovered
                          ? '#bbf7d0'
                          : modified
                            ? '#22c55e'
                            : '#a1a1aa'
                    }
                    stroke="#0d1016"
                    strokeWidth={1}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Left Callouts (LMB, Side Forward M5, Side Back M4) */}
        <div className="relative z-20 flex flex-col justify-between gap-7 py-5">
          {LEFT_BUTTONS.map((id) => renderCalloutItem(id, 'left'))}
        </div>

        {/* Center Top-Down Vector Mouse Illustration */}
        <div className="relative z-0 flex flex-col items-center justify-center">
          <svg
            ref={svgRef}
            viewBox="0 0 240 340"
            className="h-auto w-[220px] select-none md:w-[240px]"
            aria-label={SHELL_FAMILY_LABEL[shell]}
          >
            <defs>
              {/* Overhead studio matte shell gradient */}
              <linearGradient id="orMouseShell" x1="120" y1="18" x2="120" y2="318" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2c3340" />
                <stop offset="22%" stopColor="#1e242f" />
                <stop offset="56%" stopColor="#141921" />
                <stop offset="86%" stopColor="#0e1118" />
                <stop offset="100%" stopColor="#090b10" />
              </linearGradient>

              {/* Soft curved dome specular over rear palm hump */}
              <radialGradient id="orPalmGlow" cx="120" cy="212" r="115" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#e2e8f0" stopOpacity="0.085" />
                <stop offset="48%" stopColor="#94a3b8" stopOpacity="0.03" />
                <stop offset="88%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>

              {/* Left/right bevel sheen on main click paddles */}
              <linearGradient id="orPaddleShade" x1="50" y1="24" x2="190" y2="128" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#353e4e" stopOpacity="0.45" />
                <stop offset="50%" stopColor="#1b212b" stopOpacity="0.12" />
                <stop offset="100%" stopColor="#2f3747" stopOpacity="0.40" />
              </linearGradient>

              {/* Cylindrical scroll wheel rubber shading */}
              <linearGradient id="orWheelBody" x1="112" y1="0" x2="128" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#090b0f" />
                <stop offset="30%" stopColor="#2a313e" />
                <stop offset="52%" stopColor="#3b4454" />
                <stop offset="76%" stopColor="#1e242e" />
                <stop offset="100%" stopColor="#07090c" />
              </linearGradient>

              {/* Ambient drop shadow beneath floating mouse */}
              <radialGradient id="orGroundShadow" cx="120" cy="186" rx="92" ry="145" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#000000" stopOpacity="0.78" />
                <stop offset="68%" stopColor="#000000" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>

              {/* Soft LED glow */}
              <filter id="orLedGlow" x="-250%" y="-250%" width="600%" height="600%">
                <feGaussianBlur stdDeviation="2.6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Ground ambient shadow */}
            <ellipse cx="120" cy="180" rx="88" ry="148" fill="url(#orGroundShadow)" />

            {/* Side Forward Button (M5) */}
            <path
              d={spec.side5}
              fill={selectedButton === 5 ? '#22c55e' : hoveredBtn === 5 ? '#4ade80' : '#262d3a'}
              stroke={isHighlighted(5) ? '#86efac' : '#434c5e'}
              strokeWidth={isHighlighted(5) ? 1.4 : 1}
              onClick={() => onSelect(5)}
              onMouseEnter={() => setHoveredBtn(5)}
              onMouseLeave={() => setHoveredBtn(null)}
              className="cursor-pointer transition-colors duration-150"
            />

            {/* Side Back Button (M4) */}
            <path
              d={spec.side4}
              fill={selectedButton === 4 ? '#22c55e' : hoveredBtn === 4 ? '#4ade80' : '#262d3a'}
              stroke={isHighlighted(4) ? '#86efac' : '#434c5e'}
              strokeWidth={isHighlighted(4) ? 1.4 : 1}
              onClick={() => onSelect(4)}
              onMouseEnter={() => setHoveredBtn(4)}
              onMouseLeave={() => setHoveredBtn(null)}
              className="cursor-pointer transition-colors duration-150"
            />

            {spec.extraSide && (
              <path
                d={spec.extraSide}
                fill="#1d232f"
                stroke="#3a4252"
                strokeWidth={0.9}
                pointerEvents="none"
              />
            )}

            {/* Main sculpted matte mouse body */}
            <path
              d={spec.body}
              fill="url(#orMouseShell)"
              stroke="#3b4455"
              strokeWidth="1.25"
            />

            {/* Seamless rear palm dome specular shading clipped to full shell */}
            <path d={spec.body} fill="url(#orPalmGlow)" pointerEvents="none" />

            {/* Subtle left/right satin rim highlights */}
            <path
              d={spec.rimLeft}
              fill="none"
              stroke="rgba(255, 255, 255, 0.08)"
              strokeWidth="1.8"
              strokeLinecap="round"
              pointerEvents="none"
            />
            <path
              d={spec.rimRight}
              fill="none"
              stroke="rgba(255, 255, 255, 0.08)"
              strokeWidth="1.8"
              strokeLinecap="round"
              pointerEvents="none"
            />

            {spec.extra && (
              <path
                d={spec.extra}
                fill="none"
                stroke="rgba(0, 0, 0, 0.5)"
                strokeWidth="1.4"
                pointerEvents="none"
              />
            )}

            {/* LMB Base + Interactive Highlight */}
            <path
              d={spec.lmb}
              fill="url(#orPaddleShade)"
              pointerEvents="none"
            />
            <path
              d={spec.lmb}
              fill={zoneOverlayFill(1)}
              stroke={zoneOverlayStroke(1)}
              strokeWidth={isHighlighted(1) ? 1.5 : 0.9}
              onClick={() => onSelect(1)}
              onMouseEnter={() => setHoveredBtn(1)}
              onMouseLeave={() => setHoveredBtn(null)}
              className="cursor-pointer transition-colors duration-150"
            />

            {/* RMB Base + Interactive Highlight */}
            <path
              d={spec.rmb}
              fill="url(#orPaddleShade)"
              pointerEvents="none"
            />
            <path
              d={spec.rmb}
              fill={zoneOverlayFill(2)}
              stroke={zoneOverlayStroke(2)}
              strokeWidth={isHighlighted(2) ? 1.5 : 0.9}
              onClick={() => onSelect(2)}
              onMouseEnter={() => setHoveredBtn(2)}
              onMouseLeave={() => setHoveredBtn(null)}
              className="cursor-pointer transition-colors duration-150"
            />

            {/* Deep chassis chevron / split seam */}
            {spec.seam && (
              <path
                d={spec.seam}
                fill="none"
                stroke="rgba(5, 7, 10, 0.72)"
                strokeWidth="1.9"
                strokeLinecap="round"
                pointerEvents="none"
              />
            )}

            {/* Recessed dark glossy center wheel bay */}
            <rect
              x={spec.wheelBay.x}
              y={spec.wheelBay.y}
              width={spec.wheelBay.w}
              height={spec.wheelBay.h}
              rx={spec.wheelBay.rx}
              fill="#07090d"
              stroke="rgba(255, 255, 255, 0.06)"
              strokeWidth="0.9"
              pointerEvents="none"
            />

            {/* Decorative top DPI / profile buttons (for mice that have them) */}
            {spec.topButtons.map((b, i) => (
              <rect
                key={i}
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                rx={b.rx}
                fill="#1d232e"
                stroke="#374050"
                strokeWidth="0.9"
                pointerEvents="none"
              />
            ))}

            {/* Scroll Wheel Up hit zone */}
            <rect
              x={spec.wheel.x - 2}
              y={spec.wheel.y - 2}
              width={spec.wheel.w + 4}
              height={spec.wheel.h * 0.34}
              rx={4}
              fill={selectedButton === 9 ? 'rgba(34, 197, 94, 0.25)' : 'transparent'}
              onClick={() => onSelect(9)}
              onMouseEnter={() => setHoveredBtn(9)}
              onMouseLeave={() => setHoveredBtn(null)}
              className="cursor-pointer"
            />

            {/* Scroll Wheel cylindrical body */}
            <rect
              x={spec.wheel.x}
              y={spec.wheel.y}
              width={spec.wheel.w}
              height={spec.wheel.h}
              rx={spec.wheel.rx}
              fill="url(#orWheelBody)"
              stroke={
                activeId === 3 || activeId === 9 || activeId === 10
                  ? '#22c55e'
                  : '#414a5c'
              }
              strokeWidth={activeId === 3 ? 1.4 : 0.9}
              onClick={() => onSelect(3)}
              onMouseEnter={() => setHoveredBtn(3)}
              onMouseLeave={() => setHoveredBtn(null)}
              className="cursor-pointer transition-colors duration-150"
            />

            {/* Scroll Wheel rubber ridges */}
            {[0.18, 0.30, 0.42, 0.54, 0.66, 0.78].map((ratio) => {
              const ry = spec.wheel.y + spec.wheel.h * ratio;
              return (
                <line
                  key={ratio}
                  x1={spec.wheel.x + 2.5}
                  y1={ry}
                  x2={spec.wheel.x + spec.wheel.w - 2.5}
                  y2={ry}
                  stroke={isHighlighted(3) ? '#86efac' : 'rgba(10, 12, 16, 0.85)'}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  pointerEvents="none"
                />
              );
            })}

            {/* Scroll Wheel Down hit zone (bottom 1/3 overlay) */}
            <rect
              x={spec.wheel.x - 2}
              y={spec.wheel.y + spec.wheel.h * 0.66}
              width={spec.wheel.w + 4}
              height={spec.wheel.h * 0.36}
              rx={4}
              fill={selectedButton === 10 ? 'rgba(34, 197, 94, 0.25)' : 'transparent'}
              onClick={() => onSelect(10)}
              onMouseEnter={() => setHoveredBtn(10)}
              onMouseLeave={() => setHoveredBtn(null)}
              className="cursor-pointer"
            />

            {/* Status LED dot (e.g. Viper V2 Pro crisp pinhead LED under scroll wheel) */}
            {spec.led && (
              <circle
                cx={spec.led.cx}
                cy={spec.led.cy}
                r={spec.led.r}
                fill={ledColor}
                filter="url(#orLedGlow)"
                pointerEvents="none"
              />
            )}
          </svg>
        </div>

        {/* Right Callouts (RMB, Scroll Up, Middle Click, Scroll Down) */}
        <div className="relative z-20 flex flex-col justify-between gap-4 py-2">
          {RIGHT_BUTTONS.map((id) => renderCalloutItem(id, 'right'))}
        </div>
      </div>

      {/* Mobile / narrow pane fallback — stacked mouse + clean full-width untruncated list */}
      <div className="flex w-full flex-col items-center gap-4 sm:hidden">
        <svg
          viewBox="0 0 240 340"
          className="h-auto w-[190px] select-none"
          aria-label={SHELL_FAMILY_LABEL[shell]}
        >
          <path d={spec.body} fill="#141921" stroke="#3b4455" strokeWidth="1.4" />
          <path d={spec.lmb} fill={zoneOverlayFill(1)} stroke={zoneOverlayStroke(1)} onClick={() => onSelect(1)} />
          <path d={spec.rmb} fill={zoneOverlayFill(2)} stroke={zoneOverlayStroke(2)} onClick={() => onSelect(2)} />
          <rect
            x={spec.wheel.x}
            y={spec.wheel.y}
            width={spec.wheel.w}
            height={spec.wheel.h}
            rx={spec.wheel.rx}
            fill="#1e242e"
            stroke={selectedButton === 3 ? '#22c55e' : '#525b6e'}
            onClick={() => onSelect(3)}
          />
          <path d={spec.side5} fill={selectedButton === 5 ? '#22c55e' : '#262d3a'} onClick={() => onSelect(5)} />
          <path d={spec.side4} fill={selectedButton === 4 ? '#22c55e' : '#262d3a'} onClick={() => onSelect(4)} />
          {spec.led && <circle cx={spec.led.cx} cy={spec.led.cy} r={spec.led.r} fill={ledColor} />}
        </svg>
        <div className="grid w-full grid-cols-1 gap-1.5">
          {ALL_BUTTONS.map((id) => {
            const selected = selectedButton === id;
            const modified = isMod(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelect(id)}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                  selected
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-white'
                    : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-300'
                }`}
              >
                <span className="font-medium text-zinc-400">{getButtonTitle(id)}</span>
                <span className={selected || modified ? 'font-medium text-emerald-400' : 'text-zinc-200'}>
                  {getButtonAction(id)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Centered Footer (Normal / HyperShift Layer switcher + '?' tooltip) */}
      {footer && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{footer}</div>}

      <div className="mt-2 font-mono text-[10px] uppercase tracking-widest text-zinc-600">
        {SHELL_FAMILY_LABEL[shell]}
      </div>
    </div>
  );
}
