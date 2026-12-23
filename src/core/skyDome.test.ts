import { describe, it, expect } from 'vitest';
import {
  equatorialToHorizontal,
  computeSkyDomeGeometry,
  projectHorizontal,
  getStarsInSkyDome,
  getEclipticPoints,
  hitTestSkyDome,
  renderSkyDome,
  signedAzDiffDeg,
  clampSkyDomeZoom,
  clampDomePan,
  clampHorizonAltCenter
} from './skyDome.ts';
import { calculateLmst } from './starfield.ts';
import { ALL_SKY_STARS } from './zodiacStars.ts';
import { ALL_CONSTELLATION_LINES } from './constellationLines.ts';

function createMockCanvas(width = 800, height = 600): HTMLCanvasElement {
  return {
    width,
    height,
    getBoundingClientRect: () => ({ width, height }),
    getContext: () => ({
      save: () => {},
      restore: () => {},
      scale: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      beginPath: () => {},
      arc: () => {},
      ellipse: () => {},
      clip: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      strokeRect: () => {},
      setLineDash: () => {},
      translate: () => {},
      rotate: () => {},
      fillText: () => {},
      strokeText: () => {},
      measureText: (text: string) => ({ width: text.length * 6 }),
      rect: () => {},
      roundRect: () => {}
    })
  } as unknown as HTMLCanvasElement;
}

describe('All-Sky Catalog & 180° Sky Dome Engine', () => {
  it('contains all-sky bright stars across both hemispheres including Sirius and Acrux', () => {
    expect(ALL_SKY_STARS.length).toBeGreaterThan(4500);
    const names = new Set(ALL_SKY_STARS.map(s => s[4]).filter(Boolean));
    expect(names.has('Sirius')).toBe(true);
    expect(names.has('Polaris')).toBe(true);
    expect(names.has('Vega')).toBe(true);
    expect(names.has('Rigel')).toBe(true);
    expect(names.has('Acrux')).toBe(true);
    expect(names.has('Rigil Kentaurus')).toBe(true);
    expect(ALL_CONSTELLATION_LINES.length).toBeGreaterThan(500);
  });

  it('computes signed azimuth differences across 0°/360° wraparound', () => {
    expect(signedAzDiffDeg(10, 350)).toBe(20);
    expect(signedAzDiffDeg(350, 10)).toBe(-20);
    expect(signedAzDiffDeg(90, 180)).toBe(-90);
    expect(signedAzDiffDeg(270, 180)).toBe(90);
  });

  it('places Polaris near altitude ≈ observer latitude and North azimuth', () => {
    const lat = 40.0;
    const lon = -74.0;
    const date = new Date('2026-12-22T02:00:00Z');
    const lmst = calculateLmst(date, lon);
    const { alt, az } = equatorialToHorizontal(37.95, 89.26, Math.sin(lat * Math.PI / 180), Math.cos(lat * Math.PI / 180), lmst);
    expect(Math.abs(alt - lat)).toBeLessThan(1.5);
    expect(az < 5 || az > 355).toBe(true);
  });

  it('projects zenith sky dome with N top, E left, S bottom, W right', () => {
    const geom = computeSkyDomeGeometry('dome', 800, 600);
    const z = projectHorizontal(90, 0, geom)!;
    const n = projectHorizontal(0, 0, geom)!;
    const e = projectHorizontal(0, 90, geom)!;
    const s = projectHorizontal(0, 180, geom)!;
    const w = projectHorizontal(0, 270, geom)!;

    expect(Math.abs(z.px - geom.cx)).toBeLessThan(1e-6);
    expect(Math.abs(z.py - geom.cy)).toBeLessThan(1e-6);
    expect(n.py).toBeLessThan(geom.cy);
    expect(s.py).toBeGreaterThan(geom.cy);
    expect(e.px).toBeLessThan(geom.cx);
    expect(w.px).toBeGreaterThan(geom.cx);
    expect(projectHorizontal(-5, 90, geom)).toBeNull();
  });

  it('projects 180° horizon panorama accurately for both South and North facing views', () => {
    const southGeom = computeSkyDomeGeometry('horizon', 1000, 500, 180);
    const eastLookingS = projectHorizontal(10, 90, southGeom)!;
    const centerS = projectHorizontal(10, 180, southGeom)!;
    const westLookingS = projectHorizontal(10, 270, southGeom)!;
    expect(eastLookingS.px).toBeLessThan(centerS.px);
    expect(westLookingS.px).toBeGreaterThan(centerS.px);
    expect(projectHorizontal(10, 0, southGeom)).toBeNull();

    const northGeom = computeSkyDomeGeometry('horizon', 1000, 500, 0);
    const westLookingN = projectHorizontal(10, 270, northGeom)!;
    const centerN = projectHorizontal(10, 0, northGeom)!;
    const eastLookingN = projectHorizontal(10, 90, northGeom)!;
    expect(westLookingN.px).toBeLessThan(centerN.px);
    expect(eastLookingN.px).toBeGreaterThan(centerN.px);
    expect(projectHorizontal(10, 180, northGeom)).toBeNull();
  });

  it('filters stars strictly by limiting magnitude in both modes', () => {
    const baseOpts = {
      lat: 29.9,
      lon: -81.3,
      date: new Date('2026-12-22T03:00:00Z'),
      azCenterDeg: 180
    };

    const domeDark = getStarsInSkyDome({ ...baseOpts, mode: 'dome', maxMag: 6.0 }, 800, 600);
    const domeCity = getStarsInSkyDome({ ...baseOpts, mode: 'dome', maxMag: 3.5 }, 800, 600);
    expect(domeCity.stars.length).toBeGreaterThan(20);
    expect(domeCity.stars.length).toBeLessThan(domeDark.stars.length);
    for (const s of domeCity.stars) {
      expect(s.mag).toBeLessThanOrEqual(3.5);
    }

    const horizDark = getStarsInSkyDome({ ...baseOpts, mode: 'horizon', maxMag: 6.0 }, 800, 600);
    const horizCity = getStarsInSkyDome({ ...baseOpts, mode: 'horizon', maxMag: 3.0 }, 800, 600);
    expect(horizCity.stars.length).toBeLessThan(horizDark.stars.length);
    for (const s of horizCity.stars) {
      expect(s.mag).toBeLessThanOrEqual(3.0);
    }
  });

  it('generates a full 360° ecliptic curve', () => {
    const pts = getEclipticPoints();
    expect(pts.length).toBeGreaterThanOrEqual(72);
    for (const p of pts) {
      expect(p.dec).toBeGreaterThanOrEqual(-23.5);
      expect(p.dec).toBeLessThanOrEqual(23.5);
    }
  });

  it('hit-tests bodies with higher priority than nearby stars', () => {
    const stars = [
      { ra: 100, dec: 10, mag: 3.0, bv: 0, name: 'TestStar', alt: 30, az: 180, azCompass: 'S', px: 200, py: 200, radius: 3, color: '#fff' }
    ];
    const bodies = [
      { type: 'planet' as const, key: 'jupiter', name: 'Jupiter', symbol: '♃', ra: 100, dec: 10, alt: 30, az: 180, azCompass: 'S', px: 202, py: 201, radius: 4, isBelowHorizon: false }
    ];
    const hit = hitTestSkyDome(201, 200, stars, bodies);
    expect(hit?.type).toBe('planet');
    expect(hit?.name).toBe('Jupiter');
    expect(hitTestSkyDome(500, 500, stars, bodies)).toBeNull();
  });

  it('renders both dome and horizon modes cleanly on mock canvas', () => {
    const canvas = createMockCanvas(900, 650);
    const domeRes = renderSkyDome(canvas, {
      mode: 'dome',
      lat: 29.9,
      lon: -81.3,
      date: new Date('2026-12-22T03:00:00Z'),
      maxMag: 5.5,
      showConstellations: true,
      showLabels: true,
      showGrid: true,
      showRadiants: true,
      bodies: [{ type: 'moon', key: 'moon', name: 'Moon', symbol: '🌙', ra: 45, dec: 15, phaseFraction: 0.7 }],
      radiants: [{ id: 'ursids', name: 'Ursids', ra: 217, dec: 76, zhr: 10 }]
    });
    expect(domeRes.starCount).toBeGreaterThan(200);

    const horizRes = renderSkyDome(canvas, {
      mode: 'horizon',
      lat: 29.9,
      lon: -81.3,
      date: new Date('2026-12-22T03:00:00Z'),
      maxMag: 4.5,
      azCenterDeg: 180,
      showConstellations: true,
      showLabels: true,
      showGrid: true,
      showRadiants: true,
      bodies: [{ type: 'moon', key: 'moon', name: 'Moon', symbol: '🌙', ra: 45, dec: 15, phaseFraction: 0.7 }],
      radiants: [{ id: 'geminids', name: 'Geminids', ra: 112, dec: 33, zhr: 150 }]
    });
    expect(horizRes.starCount).toBeGreaterThan(50);
    expect(horizRes.starCount).toBeLessThan(domeRes.starCount);
  });

  it('clamps zoom, dome pan, and horizon altitude center accurately', () => {
    expect(clampSkyDomeZoom(0.2)).toBe(1.0);
    expect(clampSkyDomeZoom(9.0)).toBe(5.0);
    expect(clampSkyDomeZoom(Number.NaN)).toBe(1.0);
    expect(clampSkyDomeZoom(2.5)).toBe(2.5);

    expect(clampDomePan(120, -80, 1.0, 260, 800, 600)).toEqual({ panX: 0, panY: 0 });
    const panned = clampDomePan(9999, -9999, 2.5, 260, 800, 600);
    expect(panned.panX).toBeLessThan(9999);
    expect(panned.panY).toBeGreaterThan(-9999);

    expect(clampHorizonAltCenter(42.5, 1.0)).toBe(42.5);
    expect(clampHorizonAltCenter(-20, 2.0)).toBeCloseTo(18.75, 2);
    expect(clampHorizonAltCenter(110, 2.0)).toBeCloseTo(66.25, 2);
  });

  it('narrows horizontal FOV and scales dome radius when zoomed in', () => {
    const dome1x = computeSkyDomeGeometry('dome', 800, 600, 180, 28, 28, 28, 1.0);
    const dome2x = computeSkyDomeGeometry('dome', 800, 600, 180, 28, 28, 28, 2.0, 40, -30);
    expect(dome2x.domeRadius).toBeCloseTo(dome1x.domeRadius * 2, 3);
    expect(dome2x.panX).toBe(40);
    expect(dome2x.panY).toBe(-30);

    const horiz1x = computeSkyDomeGeometry('horizon', 1000, 500, 180, 28, 28, 28, 1.0);
    const horiz2x = computeSkyDomeGeometry('horizon', 1000, 500, 180, 28, 28, 28, 2.0, 0, 0, 30);
    expect(horiz1x.halfAzSpanDeg).toBe(90);
    expect(horiz2x.halfAzSpanDeg).toBe(45);
    // An object 60° off-center is visible at 1x (180° span) but outside 2x (90° span)
    expect(projectHorizontal(20, 120, horiz1x)).not.toBeNull();
    expect(projectHorizontal(20, 120, horiz2x)).toBeNull();
  });
});
