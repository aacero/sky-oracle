/**
 * 180° Full-Sky Dome (Planisphere) & Horizon Panorama Projection and Canvas Renderer.
 *
 * Supports two traditional wide-field observing views:
 * - 'dome': Zenith-centered azimuthal equidistant 180° hemisphere (horizon circle around
 *   the perimeter, Zenith at center, North top, East left, South bottom, West right).
 * - 'horizon': 180° horizontal panorama looking toward a user-selectable compass azimuth
 *   (drag/swipe horizontally to pan smoothly through all 360° of azimuth).
 */

import { ALL_SKY_STARS } from './zodiacStars.ts';
import { ALL_CONSTELLATION_LINES, CONSTELLATION_LABELS } from './constellationLines.ts';
import {
  calculateLmst,
  bvToColor,
  formatCompassBearing,
  PLANET_COLORS,
  OtherSolarBody
} from './starfield.ts';
import { t } from './i18n.ts';

export type SkyDomeMode = 'dome' | 'horizon';

export interface HorizontalCoords {
  alt: number; // Altitude in degrees (-90..+90)
  az: number;  // Azimuth in degrees (0..360, 0=N, 90=E, 180=S, 270=W)
}

export interface SkyDomeStar {
  ra: number;
  dec: number;
  mag: number;
  bv: number;
  name?: string;
  alt: number;
  az: number;
  azCompass: string;
  px: number;
  py: number;
  radius: number;
  color: string;
}

export interface SkyDomeBody {
  type: 'planet' | 'moon' | 'sun' | 'radiant';
  key: string;
  name: string;
  symbol: string;
  ra: number;
  dec: number;
  alt: number;
  az: number;
  azCompass: string;
  px: number;
  py: number;
  radius: number;
  phaseFraction?: number;
  phaseName?: string;
  isBelowHorizon: boolean;
}

export interface SkyDomeRadiant {
  id: string;
  name: string;
  ra: number;
  dec: number;
  zhr?: number;
}

export interface SelectedSkyDomeTarget {
  type: 'star' | 'planet' | 'moon' | 'sun' | 'radiant';
  key?: string;
  name: string;
  symbol?: string;
  mag?: number;
  bv?: number;
  ra: number;
  dec: number;
  alt: number;
  az: number;
  azCompass: string;
  px: number;
  py: number;
  isBelowHorizon: boolean;
}

export const SKY_DOME_MIN_ZOOM = 1.0;
export const SKY_DOME_MAX_ZOOM = 5.0;

export function clampSkyDomeZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return SKY_DOME_MIN_ZOOM;
  return Math.round(Math.max(SKY_DOME_MIN_ZOOM, Math.min(SKY_DOME_MAX_ZOOM, zoom)) * 100) / 100;
}

/**
 * Clamps dome pan offsets (in CSS pixels from viewport center) so the sky dome remains reachable.
 */
export function clampDomePan(
  panX: number,
  panY: number,
  zoom: number,
  baseDomeRadius: number,
  width: number,
  height: number
): { panX: number; panY: number } {
  const z = clampSkyDomeZoom(zoom);
  if (z <= 1.001) return { panX: 0, panY: 0 };
  const effectiveR = baseDomeRadius * z;
  const maxPanX = Math.max(0, effectiveR - Math.min(width * 0.25, baseDomeRadius * 0.35));
  const maxPanY = Math.max(0, effectiveR - Math.min(height * 0.25, baseDomeRadius * 0.35));
  return {
    panX: Math.max(-maxPanX, Math.min(maxPanX, panX)),
    panY: Math.max(-maxPanY, Math.min(maxPanY, panY))
  };
}

/**
 * Clamps horizon panorama vertical center altitude so the visible altitude window stays inside [-5°, 90°].
 */
export function clampHorizonAltCenter(altCenterDeg: number, zoom: number): number {
  const z = clampSkyDomeZoom(zoom);
  const fullSpan = 95 / z;
  const minCenter = -5 + fullSpan / 2;
  const maxCenter = 90 - fullSpan / 2;
  if (!Number.isFinite(altCenterDeg)) return 42.5;
  return Math.max(minCenter, Math.min(maxCenter, altCenterDeg));
}

export interface SkyDomeOptions {
  mode: SkyDomeMode;
  lat: number;
  lon: number;
  date: Date;
  maxMag: number;
  azCenterDeg?: number;       // For 'horizon' mode (default: 180 = South)
  altCenterDeg?: number;      // For 'horizon' mode when zoomed (default: 42.5)
  zoom?: number;              // 1.0 (full 180°) .. 5.0 (zoomed detail)
  panX?: number;              // Pixel X pan offset for 'dome' mode when zoomed
  panY?: number;              // Pixel Y pan offset for 'dome' mode when zoomed
  showConstellations?: boolean;
  showLabels?: boolean;
  showGrid?: boolean;
  showRadiants?: boolean;
  bodies?: OtherSolarBody[];
  radiants?: SkyDomeRadiant[];
  selectedTarget?: SelectedSkyDomeTarget | null;
}

export interface SkyDomeGeometry {
  mode: SkyDomeMode;
  width: number;
  height: number;
  zoom: number;
  // Dome geometry
  baseDomeRadius: number;
  cx: number;
  cy: number;
  domeRadius: number;
  panX: number;
  panY: number;
  // Horizon panorama geometry
  azCenterDeg: number;
  altCenterDeg: number;
  halfAzSpanDeg: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  horizonY: number;
  minAlt: number;
  maxAlt: number;
  plotW: number;
  plotH: number;
}

export interface SkyDomeRenderResult {
  starCount: number;
  visibleStars: SkyDomeStar[];
  visibleBodies: SkyDomeBody[];
  geometry: SkyDomeGeometry;
}

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const OBLIQUITY_RAD = 23.4393 * D2R;

/**
 * Normalizes an angle in degrees to [0, 360).
 */
export function normalizeDeg360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Signed shortest angular difference (a - b) in degrees within [-180, 180].
 */
export function signedAzDiffDeg(azDeg: number, centerDeg: number): number {
  let diff = normalizeDeg360(azDeg) - normalizeDeg360(centerDeg);
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

/**
 * Converts Equatorial coordinates (RA, Dec in degrees) to Horizontal coordinates (Alt, Az in degrees)
 * using precomputed observer latitude trig values and Local Mean Sidereal Time (LMST in degrees).
 */
export function equatorialToHorizontal(
  raDeg: number,
  decDeg: number,
  sinLat: number,
  cosLat: number,
  lmstDeg: number
): HorizontalCoords {
  const decR = decDeg * D2R;
  const sinDec = Math.sin(decR);
  const cosDec = Math.cos(decR);
  const haDeg = normalizeDeg360(lmstDeg - raDeg);
  const haR = haDeg * D2R;
  const cosHa = Math.cos(haR);
  const sinHa = Math.sin(haR);

  const sinAlt = sinLat * sinDec + cosLat * cosDec * cosHa;
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * R2D;

  const azY = -cosDec * sinHa;
  const azX = cosLat * sinDec - sinLat * cosDec * cosHa;
  const az = normalizeDeg360(Math.atan2(azY, azX) * R2D);

  return { alt, az };
}

/**
 * Computes responsive viewport geometry for either 'dome' or 'horizon' mode,
 * maximizing usable canvas space on portrait phones, landscape tablets, and desktops.
 */
export function computeSkyDomeGeometry(
  mode: SkyDomeMode,
  width: number,
  height: number,
  azCenterDeg: number = 180,
  padTop: number = 28,
  padBottom: number = 28,
  padX: number = 28,
  zoom: number = 1.0,
  panX: number = 0,
  panY: number = 0,
  altCenterDeg: number = 42.5
): SkyDomeGeometry {
  const z = clampSkyDomeZoom(zoom);
  const availW = Math.max(120, width - padX * 2);
  const availH = Math.max(120, height - padTop - padBottom);
  const baseDomeRadius = Math.max(60, Math.min(availW, availH) / 2);
  const clampedPan = clampDomePan(panX, panY, z, baseDomeRadius, width, height);
  const domeRadius = baseDomeRadius * z;
  const cx = width / 2 + clampedPan.panX;
  const cy = padTop + availH / 2 + clampedPan.panY;

  const left = Math.max(14, padX - 8);
  const right = width - left;
  const top = Math.max(24, padTop + 4);
  const bottom = height - Math.max(26, padBottom);
  const fullAltSpan = 95 / z;
  const clampedAltCenter = clampHorizonAltCenter(altCenterDeg, z);
  const minAlt = clampedAltCenter - fullAltSpan / 2;
  const maxAlt = clampedAltCenter + fullAltSpan / 2;
  const halfAzSpanDeg = 90 / z;
  const plotW = Math.max(100, right - left);
  const plotH = Math.max(100, bottom - top);
  const horizonY = top + (maxAlt / (maxAlt - minAlt)) * plotH;

  return {
    mode,
    width,
    height,
    zoom: z,
    baseDomeRadius,
    cx,
    cy,
    domeRadius,
    panX: clampedPan.panX,
    panY: clampedPan.panY,
    azCenterDeg: normalizeDeg360(azCenterDeg),
    altCenterDeg: clampedAltCenter,
    halfAzSpanDeg,
    left,
    right,
    top,
    bottom,
    horizonY,
    minAlt,
    maxAlt,
    plotW,
    plotH
  };
}

/**
 * Projects horizontal coordinates (alt, az) onto canvas pixels for the active geometry.
 * Returns null if the point is outside the visible bounds of the projection.
 */
export function projectHorizontal(
  altDeg: number,
  azDeg: number,
  geom: SkyDomeGeometry,
  allowBelowMarginDeg: number = 0
): { px: number; py: number } | null {
  if (geom.mode === 'dome') {
    if (altDeg < -allowBelowMarginDeg) return null;
    const clampedAlt = Math.max(-allowBelowMarginDeg, Math.min(90, altDeg));
    const r = ((90 - clampedAlt) / 90) * geom.domeRadius;
    const azR = azDeg * D2R;
    // Traditional observer-looking-up planisphere: North top, East LEFT, South bottom, West RIGHT
    const px = geom.cx - r * Math.sin(azR);
    const py = geom.cy - r * Math.cos(azR);
    return { px, py };
  }

  // Horizon panorama mode (180° / zoom wide)
  const minAllowed = geom.minAlt - allowBelowMarginDeg;
  if (altDeg < minAllowed || altDeg > geom.maxAlt + allowBelowMarginDeg) return null;
  const diff = signedAzDiffDeg(azDeg, geom.azCenterDeg);
  if (Math.abs(diff) > geom.halfAzSpanDeg) return null;

  // Looking outward at horizon: az increases left-to-right (East left facing S; West left facing N)
  const px = geom.left + ((diff + geom.halfAzSpanDeg) / (2 * geom.halfAzSpanDeg)) * geom.plotW;
  const py = geom.top + ((geom.maxAlt - altDeg) / (geom.maxAlt - geom.minAlt)) * geom.plotH;
  return { px, py };
}

/**
 * Computes ecliptic points (RA, Dec) sampled every 5° of ecliptic longitude.
 */
export function getEclipticPoints(): { ra: number; dec: number }[] {
  const pts: { ra: number; dec: number }[] = [];
  for (let lon = 0; lon <= 360; lon += 5) {
    const l = lon * D2R;
    const sinDec = Math.sin(OBLIQUITY_RAD) * Math.sin(l);
    const dec = Math.asin(Math.max(-1, Math.min(1, sinDec))) * R2D;
    const ra = normalizeDeg360(Math.atan2(Math.cos(OBLIQUITY_RAD) * Math.sin(l), Math.cos(l)) * R2D);
    pts.push({ ra, dec });
  }
  return pts;
}

/**
 * Star radius scaled for wide 180° view readability across mag -1.5 to 6.0.
 * Scales smoothly down on compact mobile screens so dense fields stay crisp.
 */
export function starRadiusForDome(
  mag: number,
  isDomeMode: boolean,
  domeRadius: number = 300,
  zoom: number = 1.0
): number {
  const sizeScale = isDomeMode ? Math.max(0.62, Math.min(1.0, domeRadius / 280)) : 1.0;
  const zoomBoost = Math.min(1.38, Math.pow(Math.max(1.0, zoom), 0.25));
  const base = Math.max(0.55, (6.25 - mag) * (isDomeMode ? 0.56 : 0.62)) * sizeScale * zoomBoost;
  return Math.min(isDomeMode ? 5.2 * sizeScale : 5.6, base);
}

/**
 * Checks if a label bounding box stays cleanly inside the visible sky aperture and viewport.
 */
function isBoxInSky(
  box: { x1: number; y1: number; x2: number; y2: number },
  geom: SkyDomeGeometry,
  margin: number = 5
): boolean {
  if (geom.mode === 'dome') {
    if (
      box.x1 < margin ||
      box.x2 > geom.width - margin ||
      box.y1 < margin ||
      box.y2 > geom.height - margin
    ) {
      return false;
    }
    const maxR = geom.domeRadius - margin;
    const maxR2 = maxR * maxR;
    const corners = [
      [box.x1, box.y1],
      [box.x2, box.y1],
      [box.x1, box.y2],
      [box.x2, box.y2]
    ];
    for (const [cx, cy] of corners) {
      const dx = cx - geom.cx;
      const dy = cy - geom.cy;
      if (dx * dx + dy * dy > maxR2) return false;
    }
    return true;
  }
  const bottomLimit = Math.min(geom.bottom - margin, geom.horizonY - 2);
  return (
    box.x1 >= geom.left + margin &&
    box.x2 <= geom.right - margin &&
    box.y1 >= geom.top + margin &&
    box.y2 <= bottomLimit
  );
}

/**
 * Places a label around anchor point (px, py) choosing the first candidate side
 * (Right, Left, Above, Below) that stays inside the sky aperture and avoids overlaps.
 */
function placeLabelAvoidOverlap(
  px: number,
  py: number,
  radius: number,
  textWidth: number,
  textHeight: number,
  geom: SkyDomeGeometry,
  existingBoxes: { x1: number; y1: number; x2: number; y2: number }[],
  allowFallback: boolean = false
): { x: number; y: number; box: { x1: number; y1: number; x2: number; y2: number } } | null {
  const halfH = textHeight / 2;
  const pad = 4;
  const candidates = [
    // Right
    { x: px + radius + pad, y: py, x1: px + radius + pad - 2, y1: py - halfH, x2: px + radius + pad + textWidth + 2, y2: py + halfH },
    // Left
    { x: px - radius - pad - textWidth, y: py, x1: px - radius - pad - textWidth - 2, y1: py - halfH, x2: px - radius - pad + 2, y2: py + halfH },
    // Above centered
    { x: px - textWidth / 2, y: py - radius - halfH - 2, x1: px - textWidth / 2 - 2, y1: py - radius - textHeight - 2, x2: px + textWidth / 2 + 2, y2: py - radius - 2 },
    // Below centered
    { x: px - textWidth / 2, y: py + radius + halfH + 2, x1: px - textWidth / 2 - 2, y1: py + radius + 2, x2: px + textWidth / 2 + 2, y2: py + radius + textHeight + 2 },
    // Above-right / Above-left / Below-right / Below-left diagonal offsets (great for tight conjunctions like Sun + Mercury)
    { x: px + 2, y: py - radius - halfH - 4, x1: px, y1: py - radius - textHeight - 4, x2: px + textWidth + 4, y2: py - radius - 4 },
    { x: px - textWidth - 2, y: py - radius - halfH - 4, x1: px - textWidth - 4, y1: py - radius - textHeight - 4, x2: px, y2: py - radius - 4 },
    { x: px + 2, y: py + radius + halfH + 4, x1: px, y1: py + radius + 4, x2: px + textWidth + 4, y2: py + radius + textHeight + 4 },
    { x: px - textWidth - 2, y: py + radius + halfH + 4, x1: px - textWidth - 4, y1: py + radius + 4, x2: px, y2: py + radius + textHeight + 4 }
  ];

  const overlapsAny = (b: { x1: number; y1: number; x2: number; y2: number }) =>
    existingBoxes.some(e => !(b.x2 < e.x1 || b.x1 > e.x2 || b.y2 < e.y1 || b.y1 > e.y2));

  for (const c of candidates) {
    const box = { x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2 };
    if (isBoxInSky(box, geom, 4) && !overlapsAny(box)) {
      return { x: c.x, y: c.y, box };
    }
  }

  if (allowFallback) {
    for (const c of candidates) {
      const box = { x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2 };
      if (isBoxInSky(box, geom, 2) && !overlapsAny(box)) {
        return { x: c.x, y: c.y, box };
      }
    }
    for (const c of candidates) {
      const box = { x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2 };
      if (isBoxInSky(box, geom, 2)) {
        return { x: c.x, y: c.y, box };
      }
    }
    const clampedX = Math.max(geom.left + 4, Math.min(geom.right - textWidth - 4, px - textWidth / 2));
    const clampedY = py - radius - halfH - 2;
    const box = { x1: clampedX - 2, y1: clampedY - halfH, x2: clampedX + textWidth + 2, y2: clampedY + halfH };
    return { x: clampedX, y: clampedY, box };
  }

  return null;
}

/**
 * Hit-tests user click/tap coordinates against visible bodies and stars in the 180° sky view.
 */
export function hitTestSkyDome(
  clickPx: number,
  clickPy: number,
  stars: SkyDomeStar[],
  bodies: SkyDomeBody[],
  thresholdPx: number = 18
): SelectedSkyDomeTarget | null {
  // Prioritize solar system bodies and radiants
  let bestBody: SkyDomeBody | null = null;
  let bestBodyDist = Infinity;

  for (const b of bodies) {
    const dx = clickPx - b.px;
    const dy = clickPy - b.py;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const hitR = Math.max(thresholdPx, b.radius + 10);
    if (dist <= hitR && dist < bestBodyDist) {
      bestBodyDist = dist;
      bestBody = b;
    }
  }

  if (bestBody) {
    return {
      type: bestBody.type,
      key: bestBody.key,
      name: bestBody.name,
      symbol: bestBody.symbol,
      ra: bestBody.ra,
      dec: bestBody.dec,
      alt: bestBody.alt,
      az: bestBody.az,
      azCompass: bestBody.azCompass,
      px: bestBody.px,
      py: bestBody.py,
      isBelowHorizon: bestBody.isBelowHorizon
    };
  }

  // Prefer brighter / named stars on near ties
  let bestStar: SkyDomeStar | null = null;
  let bestScore = Infinity;

  for (const s of stars) {
    const dx = clickPx - s.px;
    const dy = clickPy - s.py;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const hitR = Math.max(thresholdPx * 0.85, s.radius + 8);
    if (dist <= hitR) {
      // Slight preference for brighter stars within tap radius
      const score = dist + Math.max(0, s.mag) * 0.8;
      if (score < bestScore) {
        bestScore = score;
        bestStar = s;
      }
    }
  }

  if (bestStar) {
    return {
      type: 'star',
      name: bestStar.name || 'Unnamed Star',
      mag: bestStar.mag,
      bv: bestStar.bv,
      ra: bestStar.ra,
      dec: bestStar.dec,
      alt: bestStar.alt,
      az: bestStar.az,
      azCompass: bestStar.azCompass,
      px: bestStar.px,
      py: bestStar.py,
      isBelowHorizon: bestStar.alt < 0
    };
  }

  return null;
}

/**
 * Pure computation of visible stars in the 180° view (useful for unit testing without DOM canvas).
 */
export function getStarsInSkyDome(
  options: SkyDomeOptions,
  width: number,
  height: number
): { stars: SkyDomeStar[]; geometry: SkyDomeGeometry } {
  const azCenter = options.azCenterDeg ?? 180;
  const geom = computeSkyDomeGeometry(
    options.mode,
    width,
    height,
    azCenter,
    28,
    28,
    28,
    options.zoom ?? 1.0,
    options.panX ?? 0,
    options.panY ?? 0,
    options.altCenterDeg ?? 42.5
  );
  const latR = options.lat * D2R;
  const sinLat = Math.sin(latR);
  const cosLat = Math.cos(latR);
  const lmst = calculateLmst(options.date, options.lon);
  const isDome = options.mode === 'dome';

  const stars: SkyDomeStar[] = [];

  for (let i = 0; i < ALL_SKY_STARS.length; i++) {
    const [ra, dec, mag, bv, name] = ALL_SKY_STARS[i];
    if (mag > options.maxMag) continue;

    const { alt, az } = equatorialToHorizontal(ra, dec, sinLat, cosLat, lmst);
    if (alt < 0) continue;

    const pt = projectHorizontal(alt, az, geom);
    if (!pt) continue;

    stars.push({
      ra,
      dec,
      mag,
      bv,
      name,
      alt,
      az,
      azCompass: formatCompassBearing(az),
      px: pt.px,
      py: pt.py,
      radius: starRadiusForDome(mag, isDome, geom.baseDomeRadius, geom.zoom),
      color: bvToColor(bv)
    });
  }

  return { stars, geometry: geom };
}

/**
 * High-DPI full-viewport Canvas renderer for the 180° Sky Dome & Horizon Panorama.
 */
export function renderSkyDome(
  canvas: HTMLCanvasElement,
  options: SkyDomeOptions
): SkyDomeRenderResult {
  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
  const rect = canvas.getBoundingClientRect();
  const cssWidth = Math.max(240, Math.round(rect.width || 800));
  const cssHeight = Math.max(240, Math.round(rect.height || 600));

  canvas.width = Math.round(cssWidth * dpr);
  canvas.height = Math.round(cssHeight * dpr);

  const azCenter = options.azCenterDeg ?? 180;
  const isNarrow = cssWidth < 500;
  const geom = computeSkyDomeGeometry(
    options.mode,
    cssWidth,
    cssHeight,
    azCenter,
    options.mode === 'dome' ? 28 : 26,
    options.mode === 'dome' ? 28 : 32,
    options.mode === 'dome' ? (isNarrow ? 22 : 30) : (isNarrow ? 12 : 20),
    options.zoom ?? 1.0,
    options.panX ?? 0,
    options.panY ?? 0,
    options.altCenterDeg ?? 42.5
  );

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { starCount: 0, visibleStars: [], visibleBodies: [], geometry: geom };
  }

  const latR = options.lat * D2R;
  const sinLat = Math.sin(latR);
  const cosLat = Math.cos(latR);
  const lmst = calculateLmst(options.date, options.lon);
  const isDome = options.mode === 'dome';
  const showConstellations = options.showConstellations ?? true;
  const showLabels = options.showLabels ?? true;
  const showGrid = options.showGrid ?? true;
  const showRadiants = options.showRadiants ?? true;

  ctx.save();
  ctx.scale(dpr, dpr);

  // 1. Deep night sky backdrop
  ctx.fillStyle = '#03060d';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  // 2. Sky aperture clip + gradient
  ctx.save();
  if (isDome) {
    ctx.beginPath();
    ctx.arc(geom.cx, geom.cy, geom.domeRadius, 0, Math.PI * 2);
    const skyGrad = ctx.createRadialGradient(
      geom.cx,
      geom.cy,
      geom.domeRadius * 0.05,
      geom.cx,
      geom.cy,
      geom.domeRadius
    );
    skyGrad.addColorStop(0, '#0a1428');
    skyGrad.addColorStop(0.68, '#060c1a');
    skyGrad.addColorStop(0.92, '#0b1628');
    skyGrad.addColorStop(1, '#102030');
    ctx.fillStyle = skyGrad;
    ctx.fill();
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(geom.left, geom.top, geom.plotW, geom.plotH);
    const skyGrad = ctx.createLinearGradient(0, geom.top, 0, geom.bottom);
    skyGrad.addColorStop(0, '#040814');
    skyGrad.addColorStop(0.65, '#081226');
    skyGrad.addColorStop(0.92, '#0f2036');
    skyGrad.addColorStop(1, '#09121a');
    ctx.fillStyle = skyGrad;
    ctx.fill();
    ctx.clip();

    // Subtle below-horizon ground band (when horizon is inside the vertical viewport)
    if (geom.horizonY < geom.bottom) {
      const bandTop = Math.max(geom.top, geom.horizonY);
      ctx.fillStyle = 'rgba(12, 22, 32, 0.92)';
      ctx.fillRect(geom.left, bandTop, geom.plotW, geom.bottom - bandTop);
    }
  }

  // 3. Altitude / Azimuth Grid & Ecliptic
  if (showGrid) {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 0.9;

    if (isDome) {
      // Altitude rings (finer intervals when zoomed in)
      const altStep = geom.zoom >= 2.2 ? 15 : 30;
      for (let altRing = altStep; altRing < 90; altRing += altStep) {
        const r = ((90 - altRing) / 90) * geom.domeRadius;
        ctx.beginPath();
        ctx.arc(geom.cx, geom.cy, r, 0, Math.PI * 2);
        ctx.stroke();

        const labelY = geom.cy - r - 2;
        if (labelY >= 12 && labelY <= cssHeight - 12 && geom.cx >= 0 && geom.cx <= cssWidth) {
          ctx.font = '10px monospace';
          ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(`${altRing}°`, geom.cx + 4, labelY);
        }
      }

      // Azimuth spokes (finer intervals when zoomed in)
      const azStep = geom.zoom >= 2.2 ? 15 : 30;
      for (let az = 0; az < 360; az += azStep) {
        const azR = az * D2R;
        const xOuter = geom.cx - geom.domeRadius * Math.sin(azR);
        const yOuter = geom.cy - geom.domeRadius * Math.cos(azR);
        ctx.beginPath();
        ctx.moveTo(geom.cx, geom.cy);
        ctx.lineTo(xOuter, yOuter);
        ctx.stroke();
      }

      // Zenith crosshair
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(geom.cx - 5, geom.cy);
      ctx.lineTo(geom.cx + 5, geom.cy);
      ctx.moveTo(geom.cx, geom.cy - 5);
      ctx.lineTo(geom.cx, geom.cy + 5);
      ctx.stroke();
    } else {
      // Horizon panorama altitude grid lines (finer when zoomed in)
      const altStep = geom.zoom >= 2.0 ? 15 : 30;
      for (let altLine = altStep; altLine < 90; altLine += altStep) {
        const pt = projectHorizontal(altLine, geom.azCenterDeg, geom);
        if (!pt || pt.py < geom.top || pt.py > geom.bottom) continue;
        ctx.beginPath();
        ctx.moveTo(geom.left, pt.py);
        ctx.lineTo(geom.right, pt.py);
        ctx.stroke();

        ctx.font = '10px monospace';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${altLine}°`, geom.left + 5, pt.py - 2);
      }

      // Vertical azimuth grid lines (finer when zoomed in)
      const azStep = geom.zoom >= 3.2 ? 10 : (geom.zoom >= 1.8 ? 15 : 30);
      const startAz = Math.floor((geom.azCenterDeg - geom.halfAzSpanDeg) / azStep) * azStep;
      const endAz = geom.azCenterDeg + geom.halfAzSpanDeg;
      const lineBottom = Math.min(geom.bottom, geom.horizonY);
      for (let az = startAz; az <= endAz + azStep; az += azStep) {
        const diff = signedAzDiffDeg(az, geom.azCenterDeg);
        if (Math.abs(diff) > geom.halfAzSpanDeg) continue;
        const px = geom.left + ((diff + geom.halfAzSpanDeg) / (2 * geom.halfAzSpanDeg)) * geom.plotW;
        ctx.beginPath();
        ctx.moveTo(px, geom.top);
        ctx.lineTo(px, lineBottom);
        ctx.stroke();
      }
    }

    // Ecliptic curve (subtle dashed gold)
    const ecliptic = getEclipticPoints();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    let prevPt: { px: number; py: number; az: number } | null = null;
    for (const ep of ecliptic) {
      const h = equatorialToHorizontal(ep.ra, ep.dec, sinLat, cosLat, lmst);
      const pt = h.alt >= 0 ? projectHorizontal(h.alt, h.az, geom) : null;
      if (!pt) {
        prevPt = null;
        continue;
      }
      if (!prevPt) {
        ctx.moveTo(pt.px, pt.py);
      } else {
        const jumpX = Math.abs(pt.px - prevPt.px);
        if (!isDome && jumpX > geom.plotW * 0.5) {
          ctx.moveTo(pt.px, pt.py);
        } else {
          ctx.lineTo(pt.px, pt.py);
        }
      }
      prevPt = { px: pt.px, py: pt.py, az: h.az };
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 4. Constellation Stick Lines (all 88 IAU constellations)
  if (showConstellations) {
    ctx.save();
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.30)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let i = 0; i < ALL_CONSTELLATION_LINES.length; i++) {
      const seg = ALL_CONSTELLATION_LINES[i];
      const h1 = equatorialToHorizontal(seg.ra1, seg.dec1, sinLat, cosLat, lmst);
      const h2 = equatorialToHorizontal(seg.ra2, seg.dec2, sinLat, cosLat, lmst);
      if (h1.alt < -2 && h2.alt < -2) continue;

      if (isDome) {
        // Clip line at horizon if one end is slightly below
        const p1 = projectHorizontal(Math.max(0, h1.alt), h1.az, geom);
        const p2 = projectHorizontal(Math.max(0, h2.alt), h2.az, geom);
        if (!p1 || !p2) continue;
        ctx.moveTo(p1.px, p1.py);
        ctx.lineTo(p2.px, p2.py);
      } else {
        // Horizon panorama: skip segments wrapping across back hemisphere or far offscreen
        const d1 = signedAzDiffDeg(h1.az, geom.azCenterDeg);
        const d2 = signedAzDiffDeg(h2.az, geom.azCenterDeg);
        if (Math.abs(d1 - d2) > 90) continue;
        const edgeLimit = geom.halfAzSpanDeg + 25;
        if (Math.abs(d1) > edgeLimit && Math.abs(d2) > edgeLimit) continue;
        const x1 = geom.left + ((d1 + geom.halfAzSpanDeg) / (2 * geom.halfAzSpanDeg)) * geom.plotW;
        const y1 = geom.top + ((geom.maxAlt - h1.alt) / (geom.maxAlt - geom.minAlt)) * geom.plotH;
        const x2 = geom.left + ((d2 + geom.halfAzSpanDeg) / (2 * geom.halfAzSpanDeg)) * geom.plotW;
        const y2 = geom.top + ((geom.maxAlt - h2.alt) / (geom.maxAlt - geom.minAlt)) * geom.plotH;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // 5. Stars (filtered by shared limiting magnitude)
  const visibleStars: SkyDomeStar[] = [];
  for (let i = 0; i < ALL_SKY_STARS.length; i++) {
    const [ra, dec, mag, bv, name] = ALL_SKY_STARS[i];
    if (mag > options.maxMag) continue;

    const { alt, az } = equatorialToHorizontal(ra, dec, sinLat, cosLat, lmst);
    if (alt < 0) continue;

    const pt = projectHorizontal(alt, az, geom);
    if (!pt) continue;

    const radius = starRadiusForDome(mag, isDome, geom.baseDomeRadius, geom.zoom);
    const color = bvToColor(bv);

    // Subtle atmospheric extinction fade right near the horizon (< 5°)
    const alpha = alt < 5 ? 0.55 + (alt / 5) * 0.45 : (mag > 4.5 ? Math.max(0.42, 1.0 - (mag - 4.5) * 0.35) : 1.0);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Soft glow for bright stars (mag <= 2.2)
    if (mag <= 2.2) {
      const glowR = radius * 3.0;
      const g = ctx.createRadialGradient(pt.px, pt.py, 0, pt.px, pt.py, glowR);
      g.addColorStop(0, color);
      g.addColorStop(0.45, 'rgba(255, 255, 255, 0.22)');
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    visibleStars.push({
      ra,
      dec,
      mag,
      bv,
      name,
      alt,
      az,
      azCompass: formatCompassBearing(az),
      px: pt.px,
      py: pt.py,
      radius,
      color
    });
  }

  // 6. Subtle Constellation Name Labels (when both constellations & labels are enabled)
  const labelBoxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
  if (showConstellations && showLabels) {
    ctx.save();
    ctx.font = 'italic 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(125, 211, 252, 0.42)';

    for (let i = 0; i < CONSTELLATION_LABELS.length; i++) {
      const cl = CONSTELLATION_LABELS[i];
      const h = equatorialToHorizontal(cl.ra, cl.dec, sinLat, cosLat, lmst);
      if (h.alt < 8) continue;
      const pt = projectHorizontal(h.alt, h.az, geom);
      if (!pt) continue;
      const text = cl.name.toUpperCase();
      const w = ctx.measureText(text).width;
      const box = { x1: pt.px - w / 2 - 4, y1: pt.py - 6, x2: pt.px + w / 2 + 4, y2: pt.py + 6 };
      if (labelBoxes.some(b => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2))) {
        continue;
      }
      ctx.fillText(text, pt.px, pt.py);
      labelBoxes.push(box);
    }
    ctx.restore();
  }

  // 7. Compute & Draw Solar System Bodies + Meteor Radiants
  const visibleBodies: SkyDomeBody[] = [];

  if (showRadiants && options.radiants) {
    for (const rad of options.radiants) {
      const h = equatorialToHorizontal(rad.ra, rad.dec, sinLat, cosLat, lmst);
      if (h.alt < 0) continue;
      const pt = projectHorizontal(h.alt, h.az, geom);
      if (!pt) continue;

      const body: SkyDomeBody = {
        type: 'radiant',
        key: `radiant_${rad.id}`,
        name: rad.name,
        symbol: '☄',
        ra: rad.ra,
        dec: rad.dec,
        alt: h.alt,
        az: h.az,
        azCompass: formatCompassBearing(h.az),
        px: pt.px,
        py: pt.py,
        radius: 6,
        isBelowHorizon: false
      };
      visibleBodies.push(body);

      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([2.5, 2]);
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 2, 0, Math.PI * 2);
      ctx.fill();

      if (showLabels) {
        ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const rLabel = rad.name.replace(/ Radiant$/, '');
        const rw = ctx.measureText(rLabel).width;
        const placed = placeLabelAvoidOverlap(pt.px, pt.py, 7, rw, 12, geom, labelBoxes, false);
        if (placed) {
          ctx.strokeStyle = 'rgba(2, 6, 17, 0.9)';
          ctx.lineWidth = 3;
          ctx.strokeText(rLabel, placed.x, placed.y);
          ctx.fillStyle = '#7dd3fc';
          ctx.fillText(rLabel, placed.x, placed.y);
          labelBoxes.push(placed.box);
        }
      }
      ctx.restore();
    }
  }

  const projectedBodies: { b: OtherSolarBody; h: HorizontalCoords; pt: { px: number; py: number }; radius: number }[] = [];
  for (const b of options.bodies ?? []) {
    const h = equatorialToHorizontal(b.ra, b.dec, sinLat, cosLat, lmst);
    const pt = h.alt >= 0 ? projectHorizontal(h.alt, h.az, geom) : null;
    if (!pt) continue;
    const radius = b.type === 'moon' ? 6.5 : b.type === 'sun' ? 7.5 : 4.2;
    projectedBodies.push({ b, h, pt, radius });
    // Pre-reserve every body's disc so one body's label never covers another body
    labelBoxes.push({ x1: pt.px - radius - 2, y1: pt.py - radius - 2, x2: pt.px + radius + 2, y2: pt.py + radius + 2 });
  }

  for (const { b, h, pt, radius } of projectedBodies) {
    const body: SkyDomeBody = {
      type: b.type,
      key: b.key,
      name: b.name,
      symbol: b.symbol,
      ra: b.ra,
      dec: b.dec,
      alt: h.alt,
      az: h.az,
      azCompass: formatCompassBearing(h.az),
      px: pt.px,
      py: pt.py,
      radius,
      phaseFraction: b.phaseFraction,
      phaseName: b.phaseName,
      isBelowHorizon: h.alt < 0
    };
    visibleBodies.push(body);

    const pColors = PLANET_COLORS[b.key] || {
      fill: '#fde68a',
      stroke: '#eab308',
      glow: 'rgba(253, 230, 138, 0.5)',
      name: b.name
    };

    ctx.save();
    if (b.type === 'sun') {
      const sGlow = ctx.createRadialGradient(pt.px, pt.py, 2, pt.px, pt.py, 22);
      sGlow.addColorStop(0, 'rgba(254, 240, 138, 0.9)');
      sGlow.addColorStop(0.4, 'rgba(245, 158, 11, 0.45)');
      sGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = sGlow;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (b.type === 'moon') {
      const mGlow = ctx.createRadialGradient(pt.px, pt.py, 2, pt.px, pt.py, 17);
      mGlow.addColorStop(0, 'rgba(226, 232, 240, 0.55)');
      mGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = mGlow;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 17, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const ill = Math.max(0, Math.min(1, b.phaseFraction ?? 0.5));
      if (ill > 0.03) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.translate(pt.px, pt.py);
        ctx.fillStyle = '#fef3c7';
        if (ill >= 0.96) {
          ctx.beginPath();
          ctx.arc(0, 0, radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, false);
          const k = 2 * ill - 1;
          ctx.ellipse(0, 0, Math.abs(k) * radius, radius, 0, Math.PI / 2, -Math.PI / 2, k < 0);
          ctx.fill();
        }
        ctx.restore();
      }
    } else {
      const g = ctx.createRadialGradient(pt.px, pt.py, 1, pt.px, pt.py, 13);
      g.addColorStop(0, pColors.glow);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 13, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pColors.fill;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pColors.stroke;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    // Reserve body disc area and place label without overlapping other bodies or clipping at edge
    labelBoxes.push({ x1: pt.px - radius - 2, y1: pt.py - radius - 2, x2: pt.px + radius + 2, y2: pt.py + radius + 2 });
    const bodyLabel = b.type === 'moon'
      ? `${b.symbol} ${t('planets.moon')}`
      : b.type === 'sun'
      ? `${b.symbol} ${t('planets.sun')}`
      : `${b.symbol} ${b.name}`;
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const bw = ctx.measureText(bodyLabel).width;
    const placed = placeLabelAvoidOverlap(pt.px, pt.py, radius + 2, bw, 14, geom, labelBoxes, true)!;
    ctx.strokeStyle = 'rgba(2, 6, 17, 0.95)';
    ctx.lineWidth = 3.2;
    ctx.strokeText(bodyLabel, placed.x, placed.y);
    ctx.fillStyle = b.type === 'sun' ? '#fde047' : b.type === 'moon' ? '#fef3c7' : '#ffffff';
    ctx.fillText(bodyLabel, placed.x, placed.y);
    labelBoxes.push(placed.box);
    ctx.restore();
  }

  // 8. Bright Named Star Labels (collision-avoidant & aperture-bounded)
  if (showLabels) {
    ctx.save();
    ctx.font = isDome && isNarrow
      ? 'bold 9px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      : 'bold 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const maxLabels = isDome
      ? Math.round((isNarrow ? 16 : 24) * Math.min(2.2, Math.sqrt(geom.zoom)))
      : Math.round(28 * Math.min(2.2, Math.sqrt(geom.zoom)));
    const labelMagCutoff = geom.zoom >= 3.2 ? 4.5 : (geom.zoom >= 1.9 ? 3.5 : 2.6);
    const strictMagCutoff = geom.zoom >= 3.2 ? 3.5 : (geom.zoom >= 1.9 ? 2.5 : 1.8);
    let drawn = 0;

    for (let i = 0; i < visibleStars.length && drawn < maxLabels; i++) {
      const s = visibleStars[i];
      if (!s.name || s.mag > labelMagCutoff || (s.name.includes(' ') && s.mag > strictMagCutoff)) {
        continue;
      }
      const tw = ctx.measureText(s.name).width;
      const placed = placeLabelAvoidOverlap(s.px, s.py, s.radius, tw, 12, geom, labelBoxes, false);
      if (!placed) continue;
      ctx.strokeStyle = 'rgba(2, 6, 17, 0.92)';
      ctx.lineWidth = 3;
      ctx.strokeText(s.name, placed.x, placed.y);
      ctx.fillStyle = s.mag <= 1.2 ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(s.name, placed.x, placed.y);
      labelBoxes.push(placed.box);
      drawn++;
    }
    ctx.restore();
  }

  // 9. Selected Target Reticle
  if (options.selectedTarget) {
    const sel = options.selectedTarget;
    const h = equatorialToHorizontal(sel.ra, sel.dec, sinLat, cosLat, lmst);
    const pt = h.alt >= 0 ? projectHorizontal(h.alt, h.az, geom) : null;
    if (pt) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pt.px - 17, pt.py); ctx.lineTo(pt.px - 11, pt.py);
      ctx.moveTo(pt.px + 11, pt.py); ctx.lineTo(pt.px + 17, pt.py);
      ctx.moveTo(pt.px, pt.py - 17); ctx.lineTo(pt.px, pt.py - 11);
      ctx.moveTo(pt.px, pt.py + 11); ctx.lineTo(pt.px, pt.py + 17);
      ctx.stroke();
      ctx.restore();
    }
  }

  // End sky clip
  ctx.restore();

  // 10. Horizon Border & Compass Ring / Labels (drawn outside clip for crispness)
  if (isDome) {
    // Emerald horizon ring
    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(geom.cx, geom.cy, geom.domeRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Cardinal & Intercardinal compass labels around the rim
    const compassDirs = [
      { az: 0, label: 'N', major: true },
      { az: 45, label: 'NE', major: false },
      { az: 90, label: 'E', major: true },
      { az: 135, label: 'SE', major: false },
      { az: 180, label: 'S', major: true },
      { az: 225, label: 'SW', major: false },
      { az: 270, label: 'W', major: true },
      { az: 315, label: 'NW', major: false }
    ];

    for (const d of compassDirs) {
      const azR = d.az * D2R;
      const dist = geom.domeRadius + 16;
      const lx = geom.cx - dist * Math.sin(azR);
      const ly = geom.cy - dist * Math.cos(azR);

      ctx.font = d.major ? 'bold 13px monospace' : 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = d.az === 0 ? '#f87171' : (d.major ? '#34d399' : '#94a3b8');
      ctx.fillText(d.label, lx, ly);
    }
    ctx.restore();
  } else {
    // Horizon line (only when visible inside vertical zoom window) & frame border
    ctx.save();
    if (geom.horizonY >= geom.top && geom.horizonY <= geom.bottom) {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(geom.left, geom.horizonY);
      ctx.lineTo(geom.right, geom.horizonY);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(48, 54, 61, 0.9)';
    ctx.lineWidth = 1;
    ctx.strokeRect(geom.left, geom.top, geom.plotW, geom.plotH);

    // Compass ticks along the horizon line (or pinned to bottom axis when zoomed high above horizon)
    const tickY = Math.min(geom.bottom - 18, geom.horizonY);
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    for (let i = 0; i < dirs.length; i++) {
      const az = i * 45;
      const diff = signedAzDiffDeg(az, geom.azCenterDeg);
      if (Math.abs(diff) > geom.halfAzSpanDeg) continue;
      const px = geom.left + ((diff + geom.halfAzSpanDeg) / (2 * geom.halfAzSpanDeg)) * geom.plotW;
      const isMajor = az % 90 === 0;

      if (geom.horizonY >= geom.top && geom.horizonY <= geom.bottom) {
        ctx.strokeStyle = isMajor ? 'rgba(52, 211, 153, 0.9)' : 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = isMajor ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(px, geom.horizonY - 4);
        ctx.lineTo(px, geom.horizonY + 5);
        ctx.stroke();
      }

      ctx.font = isMajor ? 'bold 12px monospace' : 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = az === 0 ? '#f87171' : (isMajor ? '#34d399' : '#cbd5e1');
      ctx.fillText(dirs[i], px, tickY + 7);
    }

    // Center facing & FOV span indicator at top
    ctx.font = 'bold 10.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#38bdf8';
    const fovWidth = Math.round(geom.halfAzSpanDeg * 2);
    ctx.fillText(
      `▲ ZENITH · ${t('sky_dome.facing_center', { dir: formatCompassBearing(geom.azCenterDeg), deg: Math.round(geom.azCenterDeg) })}${geom.zoom > 1.01 ? ` · ${fovWidth}° FOV` : ''}`,
      geom.left + geom.plotW / 2,
      geom.top - 5
    );
    ctx.restore();
  }

  ctx.restore();

  return {
    starCount: visibleStars.length,
    visibleStars,
    visibleBodies,
    geometry: geom
  };
}
