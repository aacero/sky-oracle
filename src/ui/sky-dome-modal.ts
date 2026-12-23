/**
 * Full-Screen 180° Sky View Modal & Shared Limiting Magnitude Control.
 *
 * Uses the entire viewport (100dvh, safe-area aware) so both the Zenith Sky Dome
 * (Planisphere) and the Horizon 180° Panorama Arc fill the device's screen.
 */

import { formatTime } from '../core/astronomy.ts';
import { t } from '../core/i18n.ts';
import {
  SkyDomeMode,
  SelectedSkyDomeTarget
} from '../core/skyDome.ts';
import { bvToSpectralClass, formatCompassBearing, formatDec, formatRa } from '../core/starfield.ts';
import {
  LIMITING_MAG_PRESETS,
  MAX_LIMITING_MAG,
  MIN_LIMITING_MAG,
  escapeHtml
} from '../core/storage.ts';

export interface SkyDomeModalProps {
  mode: SkyDomeMode;
  azCenterDeg: number;
  zoom: number;
  limitingMag: number;
  showConstellations: boolean;
  showLabels: boolean;
  showGrid: boolean;
  showRadiants: boolean;
  controlsCollapsed: boolean;
  timeOffsetHours: number;
  effectiveDate: Date;
  locationPlace: string;
  starCount: number;
  selectedTarget: SelectedSkyDomeTarget | null;
  isFullscreen: boolean;
}

const COMPASS_BUTTONS = [
  { az: 0, label: 'N' },
  { az: 45, label: 'NE' },
  { az: 90, label: 'E' },
  { az: 135, label: 'SE' },
  { az: 180, label: 'S' },
  { az: 225, label: 'SW' },
  { az: 270, label: 'W' },
  { az: 315, label: 'NW' }
];

function getPresetLabel(key: string): string {
  switch (key) {
    case 'city': return t('starfield.mag_preset_city');
    case 'suburb': return t('starfield.mag_preset_suburb');
    case 'rural': return t('starfield.mag_preset_rural');
    case 'dark': return t('starfield.mag_preset_dark');
    default: return key;
  }
}

/**
 * Reusable limiting magnitude slider & sky-condition preset strip used in both
 * the Planet/Radiant Starfield modal and the 180° Full-Sky View.
 */
export function renderLimitingMagControl(
  limitingMag: number,
  inputId: string,
  valueId: string,
  presetClass: string,
  compact: boolean = false
): string {
  const formatted = limitingMag.toFixed(1);
  return `
    <div class="flex ${compact ? 'flex-row flex-wrap items-center gap-2' : 'flex-col gap-1.5'} w-full">
      <div class="flex items-center gap-2 ${compact ? 'flex-1 min-w-[170px]' : 'w-full'}">
        <label for="${inputId}" class="text-[11px] font-bold text-[#8b949e] uppercase tracking-wider shrink-0 flex items-center gap-1">
          <span>✦</span>
          <span>${t('starfield.limiting_mag')}:</span>
        </label>
        <input
          type="range"
          id="${inputId}"
          class="mag-slider flex-1 min-w-[80px]"
          min="${MIN_LIMITING_MAG.toFixed(1)}"
          max="${MAX_LIMITING_MAG.toFixed(1)}"
          step="0.1"
          value="${formatted}"
          aria-label="${t('starfield.limiting_mag')}"
        />
        <span id="${valueId}" class="font-mono font-bold text-amber-300 text-xs shrink-0 w-10 text-right">≤ ${formatted}</span>
      </div>

      <div class="flex items-center gap-1 flex-wrap ${compact ? '' : 'justify-between sm:justify-start'}">
        ${LIMITING_MAG_PRESETS.map(p => {
          const active = Math.abs(limitingMag - p.mag) < 0.05;
          return `
            <button
              type="button"
              class="${presetClass} px-2 py-0.5 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                active
                  ? 'bg-amber-500/25 text-amber-200 border-amber-400/50'
                  : 'bg-white/[0.04] text-[#8b949e] border-[#30363d]/70 hover:text-white hover:bg-white/10'
              }"
              data-mag="${p.mag.toFixed(1)}"
              title="${getPresetLabel(p.key)} (mag ≤ ${p.mag.toFixed(1)})"
            >
              ${getPresetLabel(p.key)} ${p.mag.toFixed(1)}
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

export function renderSkyDomeModal(props: SkyDomeModalProps): string {
  const isLive = props.timeOffsetHours === 0;
  const offsetLabel = isLive
    ? t('starfield.preset_now')
    : `${props.timeOffsetHours > 0 ? '+' : ''}${props.timeOffsetHours.toFixed(1).replace(/\.0$/, '')}h`;
  const sel = props.selectedTarget;
  const canOpenEyepiece = sel && (sel.type === 'planet' || sel.type === 'moon' || sel.type === 'sun' || sel.type === 'radiant') && Boolean(sel.key);

  return `
    <div id="skyDomeOverlay" class="fixed inset-0 z-50 bg-[#03060d] flex flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label="${t('sky_dome.title')}">
      <!-- Compact Top Bar -->
      <div class="sky-dome-topbar flex items-center justify-between gap-2 px-2.5 sm:px-4 py-2 bg-[#0b1019]/92 backdrop-blur-md border-b border-[#30363d]/80 shrink-0 z-20">
        <!-- Title & Mode Toggle -->
        <div class="flex items-center gap-2 min-w-0">
          <div class="flex items-center bg-black/45 border border-[#30363d] rounded-xl p-0.5 shrink-0">
            <button
              id="btnSkyModeDome"
              type="button"
              class="px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                props.mode === 'dome'
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                  : 'text-[#8b949e] hover:text-white border border-transparent'
              }"
              title="${t('sky_dome.mode_dome_tip')}"
            >
              <span>◯</span>
              <span>${t('sky_dome.mode_dome')}</span>
            </button>
            <button
              id="btnSkyModeHorizon"
              type="button"
              class="px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                props.mode === 'horizon'
                  ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                  : 'text-[#8b949e] hover:text-white border border-transparent'
              }"
              title="${t('sky_dome.mode_horizon_tip')}"
            >
              <span>◠</span>
              <span>${t('sky_dome.mode_horizon')}</span>
            </button>
          </div>

          <div class="hidden md:flex items-center gap-2 text-xs text-[#8b949e] min-w-0">
            <span class="truncate max-w-[180px] text-[#e6edf3] font-medium">📍 ${escapeHtml(props.locationPlace)}</span>
            <span class="font-mono ${isLive ? 'text-emerald-400' : 'text-amber-300'}">${formatTime(props.effectiveDate)} (${offsetLabel})</span>
            <span id="skyDomeStarCount" class="font-mono text-[#8b949e]">${t('starfield.stars_count', { count: props.starCount })} · ≤${props.limitingMag.toFixed(1)}</span>
          </div>
        </div>

        <!-- Right Quick Actions -->
        <div class="flex items-center gap-1.5 shrink-0">
          <button
            id="btnSkyDomeToggleControls"
            type="button"
            class="px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              props.controlsCollapsed
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/40 hover:bg-amber-500/30'
                : 'bg-white/5 text-[#e6edf3] border-[#30363d] hover:bg-white/10'
            }"
            title="${props.controlsCollapsed ? t('sky_dome.show_controls') : t('sky_dome.hide_controls')}"
          >
            ${props.controlsCollapsed ? `⚙ ${t('sky_dome.show_controls')}` : `▾ ${t('sky_dome.hide_controls')}`}
          </button>

          <button
            id="btnSkyDomeFullscreen"
            type="button"
            class="p-1.5 rounded-xl text-[#8b949e] hover:text-white bg-white/5 hover:bg-white/10 border border-[#30363d] transition cursor-pointer"
            title="${props.isFullscreen ? t('app.fullscreen_exit') : t('app.fullscreen_enter')}"
            aria-label="${props.isFullscreen ? t('app.fullscreen_exit') : t('app.fullscreen_enter')}"
          >
            ${props.isFullscreen
              ? `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 9L4 4m0 0h5m-5 0v5m6 6l5 5m0 0h-5m5 0v-5m-6-6l5-5m0 0h-5m5 0v5m-6 6l-5 5m0 0h5m-5 0v-5"/></svg>`
              : `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4m0 0h4M4 4l5 5m11-5h-4m4 0v4m0-4l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"/></svg>`
            }
          </button>

          <button
            id="btnCloseSkyDome"
            type="button"
            class="p-1.5 rounded-xl text-[#8b949e] hover:text-white bg-white/5 hover:bg-white/10 border border-[#30363d] transition cursor-pointer"
            title="${t('modal.close')}"
            aria-label="${t('modal.close')}"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
          </button>
        </div>
      </div>

      <!-- Main Full-Viewport Sky Canvas -->
      <div class="relative flex-1 min-h-0 w-full overflow-hidden">
        <canvas
          id="skyDomeCanvas"
          class="w-full h-full block touch-none ${props.mode === 'horizon' || props.zoom > 1.01 ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}"
        ></canvas>

        <!-- Minimal Mobile Readout Pill (top-left on <md or when controls collapsed) -->
        <div class="${props.controlsCollapsed ? 'flex' : 'flex md:hidden'} pointer-events-none absolute top-2 left-2.5 items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm border border-[#30363d]/70 text-[10px] font-mono text-[#cbd5e1]">
          <span class="${isLive ? 'text-emerald-400' : 'text-amber-300'}">${formatTime(props.effectiveDate)}</span>
          <span class="opacity-40">·</span>
          <span id="skyDomeStarCountMobile">${props.starCount}★ ≤${props.limitingMag.toFixed(1)}</span>
        </div>

        <!-- Floating Zoom Controls (works on desktop wheel/trackpad pinch & mobile pinch-to-zoom) -->
        <div class="absolute top-2 right-2.5 flex items-center gap-1 z-20">
          ${props.mode === 'horizon' ? `
            <div class="hidden sm:block pointer-events-none px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
              ${t('sky_dome.drag_pan')}
            </div>
          ` : ''}
          <div class="flex items-center bg-black/70 backdrop-blur-sm border border-[#30363d]/85 rounded-xl p-0.5 shadow-lg">
            <button
              id="btnSkyDomeZoomOut"
              type="button"
              class="w-6 h-6 flex items-center justify-center rounded-lg text-sm font-bold text-[#e6edf3] hover:bg-white/10 active:scale-95 transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              ${props.zoom <= 1.01 ? 'disabled' : ''}
              title="Zoom Out (−)"
              aria-label="Zoom out"
            >−</button>
            <button
              id="btnSkyDomeZoomReset"
              type="button"
              class="px-1.5 h-6 flex items-center justify-center rounded-lg font-mono font-bold text-[11px] ${props.zoom > 1.01 ? 'text-amber-300 hover:bg-white/10' : 'text-[#8b949e]'} transition cursor-pointer"
              title="Reset zoom to 1.0×"
              aria-label="Reset zoom"
            >${props.zoom.toFixed(1)}×</button>
            <button
              id="btnSkyDomeZoomIn"
              type="button"
              class="w-6 h-6 flex items-center justify-center rounded-lg text-sm font-bold text-[#e6edf3] hover:bg-white/10 active:scale-95 transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              ${props.zoom >= 4.99 ? 'disabled' : ''}
              title="Zoom In (+)"
              aria-label="Zoom in"
            >+</button>
          </div>
        </div>

        <!-- Floating Selected Target Inspector Card -->
        ${sel ? `
          <div class="absolute bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md p-3 rounded-2xl bg-[#0f1623]/94 backdrop-blur-md border border-sky-500/45 shadow-2xl text-xs z-20">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-lg shrink-0">${sel.symbol || (sel.type === 'star' ? '⭐' : sel.type === 'moon' ? '🌙' : sel.type === 'sun' ? '☀️' : sel.type === 'radiant' ? '☄' : '🪐')}</span>
                <div class="min-w-0">
                  <h4 class="font-bold text-[#e6edf3] text-sm truncate">${escapeHtml(sel.name)}</h4>
                  <div class="font-mono text-[11px] text-sky-300 flex items-center gap-2 flex-wrap">
                    <span>Alt ${sel.alt >= 0 ? '+' : ''}${sel.alt.toFixed(1)}°</span>
                    <span>Az ${sel.az.toFixed(0)}° ${sel.azCompass}</span>
                    ${sel.mag !== undefined ? `<span class="text-amber-300">Mag ${sel.mag >= 0 ? '+' : ''}${sel.mag.toFixed(2)}</span>` : ''}
                  </div>
                </div>
              </div>
              <button id="btnDeselectSkyDomeTarget" type="button" class="p-1 rounded-lg text-[#8b949e] hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0" aria-label="${t('modal.close')}">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
              </button>
            </div>

            <div class="mt-2 pt-2 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap">
              <div class="text-[11px] text-[#8b949e] font-mono">
                RA ${formatRa(sel.ra)} · Dec ${formatDec(sel.dec)}
                ${sel.bv !== undefined ? ` · <span style="color:${bvToSpectralClass(sel.bv).color}">${bvToSpectralClass(sel.bv).type}</span>` : ''}
              </div>
              ${canOpenEyepiece ? `
                <button
                  id="btnSkyDomeOpenEyepiece"
                  type="button"
                  data-target-key="${escapeHtml(sel.key || '')}"
                  class="px-2.5 py-1 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/50 text-sky-100 font-bold text-[11px] transition cursor-pointer"
                >
                  🔭 ${t('sky_dome.open_eyepiece')}
                </button>
              ` : ''}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- Collapsible Bottom Control Dock -->
      ${props.controlsCollapsed ? '' : `
        <div class="sky-dome-dock shrink-0 bg-[#0b1019]/94 backdrop-blur-md border-t border-[#30363d]/80 px-2.5 sm:px-4 py-2 flex flex-col gap-2 z-20">
          <!-- Row 1: Limiting Magnitude + Layer Toggles -->
          <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
            <div class="flex-1 min-w-0">
              ${renderLimitingMagControl(props.limitingMag, 'skyDomeMagSlider', 'skyDomeMagValue', 'btnSkyDomeMagPreset', true)}
            </div>

            <div class="flex items-center gap-1.5 flex-wrap shrink-0">
              <button
                id="btnSkyDomeToggleLines"
                type="button"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  props.showConstellations
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                    : 'bg-white/5 text-[#8b949e] border-[#30363d] hover:text-white'
                }"
              >
                ✨ ${props.showConstellations ? t('starfield.lines') : t('starfield.lines_off')}
              </button>

              <button
                id="btnSkyDomeToggleLabels"
                type="button"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  props.showLabels
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-white/5 text-[#8b949e] border-[#30363d] hover:text-white'
                }"
              >
                🏷️ ${props.showLabels ? t('starfield.names') : t('starfield.names_off')}
              </button>

              <button
                id="btnSkyDomeToggleGrid"
                type="button"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  props.showGrid
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-white/5 text-[#8b949e] border-[#30363d] hover:text-white'
                }"
              >
                # ${t('sky_dome.grid')}
              </button>

              <button
                id="btnSkyDomeToggleRadiants"
                type="button"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  props.showRadiants
                    ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                    : 'bg-white/5 text-[#8b949e] border-[#30363d] hover:text-white'
                }"
              >
                ☄ ${t('sky_dome.radiants')}
              </button>
            </div>
          </div>

          <!-- Row 2: Horizon Azimuth Direction Picker (Horizon Mode Only) + Time Controls -->
          <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1.5 border-t border-[#30363d]/50">
            ${props.mode === 'horizon' ? `
              <div class="flex items-center gap-1 flex-wrap">
                <span class="text-[10px] font-bold uppercase text-[#8b949e] mr-1">${t('sky_dome.facing')}:</span>
                ${COMPASS_BUTTONS.map(d => {
                  const isActive = Math.abs(((props.azCenterDeg - d.az + 540) % 360) - 180) < 15;
                  return `
                    <button
                      type="button"
                      class="btnSkyDomeAz px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border transition cursor-pointer ${
                        isActive
                          ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50'
                          : 'bg-white/[0.04] text-[#8b949e] border-[#30363d]/70 hover:text-white hover:bg-white/10'
                      }"
                      data-az="${d.az}"
                    >
                      ${d.label}
                    </button>
                  `;
                }).join('')}
                <span class="text-[10px] font-mono text-emerald-300 ml-1 hidden md:inline">${Math.round(props.azCenterDeg)}° ${formatCompassBearing(props.azCenterDeg)}</span>
              </div>
            ` : `
              <div class="text-[11px] text-[#8b949e] hidden sm:block">
                ${t('sky_dome.dome_hint')}
              </div>
            `}

            <div class="flex items-center gap-1 flex-wrap">
              <button type="button" class="btnSkyDomeTimeStep px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/5 border border-[#30363d] text-[#e6edf3] hover:bg-white/10 cursor-pointer" data-step="-1">−1h</button>
              <button type="button" class="btnSkyDomeTimePreset px-2 py-0.5 rounded-md text-[11px] font-semibold border cursor-pointer ${isLive ? 'bg-emerald-500/25 text-emerald-200 border-emerald-500/40' : 'bg-white/[0.04] text-[#8b949e] border-[#30363d]/70 hover:text-white'}" data-time-preset="now">${t('starfield.preset_now')}</button>
              <button type="button" class="btnSkyDomeTimePreset px-2 py-0.5 rounded-md text-[11px] font-semibold border bg-white/[0.04] text-[#8b949e] border-[#30363d]/70 hover:text-white cursor-pointer" data-time-preset="dusk">${t('starfield.preset_dusk')}</button>
              <button type="button" class="btnSkyDomeTimePreset px-2 py-0.5 rounded-md text-[11px] font-semibold border bg-white/[0.04] text-[#8b949e] border-[#30363d]/70 hover:text-white cursor-pointer" data-time-preset="10pm">22:00</button>
              <button type="button" class="btnSkyDomeTimePreset px-2 py-0.5 rounded-md text-[11px] font-semibold border bg-white/[0.04] text-[#8b949e] border-[#30363d]/70 hover:text-white cursor-pointer" data-time-preset="2am">02:00</button>
              <button type="button" class="btnSkyDomeTimePreset px-2 py-0.5 rounded-md text-[11px] font-semibold border bg-white/[0.04] text-[#8b949e] border-[#30363d]/70 hover:text-white cursor-pointer" data-time-preset="dawn">${t('starfield.preset_dawn')}</button>
              <button type="button" class="btnSkyDomeTimeStep px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/5 border border-[#30363d] text-[#e6edf3] hover:bg-white/10 cursor-pointer" data-step="1">+1h</button>
            </div>
          </div>
        </div>
      `}
    </div>
  `;
}
