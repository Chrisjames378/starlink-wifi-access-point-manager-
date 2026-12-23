import * as satellite from 'satellite.js';
import type {
  ElevationCurvePoint,
  NzStation,
  OrbitalTrackPoint,
  SatelliteLiveState,
  SatellitePass,
  SatelliteTle,
  SkyPlotPoint,
} from '../types';

const EARTH_RADIUS_KM = 6371.0;
const SPEED_OF_LIGHT_KM_S = 299792.458;

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

export function buildSatRec(sat: SatelliteTle) {
  return satellite.twoline2satrec(sat.line1, sat.line2);
}

/**
 * Infers the primary nominal downlink frequency (MHz) for Doppler calculations.
 */
export function getNominalFrequencyMhz(sat: SatelliteTle): number {
  if (sat.nominalFreqMhz && sat.nominalFreqMhz > 0) return sat.nominalFreqMhz;
  const dl = sat.downlink.toLowerCase();
  if (dl.includes('137.1')) return 137.1;
  if (dl.includes('137.9125')) return 137.9125;
  if (dl.includes('137.62')) return 137.62;
  if (dl.includes('7812')) return 7812.0;
  if (dl.includes('1698')) return 1698.0;
  if (dl.includes('145.8')) return 145.8;
  if (dl.includes('437.8')) return 437.8;
  if (sat.group === 'starlink' || dl.includes('10.7')) return 11700.0; // Ku-band center
  if (dl.includes('1707')) return 1707.0;
  return 137.5;
}

export function computeDopplerShift(
  freqMhz: number,
  rangeRateKmS: number
): { shiftHz: number; correctedMhz: number; trend: 'Approaching' | 'Receding' | 'TCA' } {
  // Approaching => negative rangeRate => positive Doppler shift (+Δf)
  const shiftHz = -(rangeRateKmS / SPEED_OF_LIGHT_KM_S) * (freqMhz * 1_000_000);
  const correctedMhz = freqMhz + shiftHz / 1_000_000;
  const trend = rangeRateKmS < -0.15 ? 'Approaching' : rangeRateKmS > 0.15 ? 'Receding' : 'TCA';
  return { shiftHz, correctedMhz, trend };
}

export function propagateSatellite(
  sat: SatelliteTle,
  observer: NzStation,
  date: Date
): SatelliteLiveState {
  const satrec = buildSatRec(sat);
  const posVel = satellite.propagate(satrec, date);

  if (
    !posVel ||
    !posVel.position ||
    typeof posVel.position === 'boolean' ||
    !posVel.velocity ||
    typeof posVel.velocity === 'boolean'
  ) {
    return {
      id: sat.id,
      lat: 0,
      lon: 0,
      altKm: 0,
      velocityKmS: 0,
      azimuthDeg: 0,
      elevationDeg: -90,
      rangeKm: 0,
      groundDistanceKm: 0,
      rangeRateKmS: 0,
      footprintRadiusKm: 0,
      inclinationDeg: 0,
      orbitalPeriodMin: 0,
      isVisible: false,
      valid: false,
    };
  }

  const gmst = satellite.gstime(date);
  const geodetic = satellite.eciToGeodetic(posVel.position, gmst);
  const observerGd = {
    longitude: satellite.degreesToRadians(observer.lon),
    latitude: satellite.degreesToRadians(observer.lat),
    height: observer.altKm,
  };
  const positionEcf = satellite.eciToEcf(posVel.position, gmst);
  const lookAngles = satellite.ecfToLookAngles(observerGd, positionEcf);

  // Finite-difference slant range rate (km/s) over 1 second for real Doppler shift
  const nextDate = new Date(date.getTime() + 1000);
  const nextPosVel = satellite.propagate(satrec, nextDate);
  let rangeRateKmS = 0;
  if (nextPosVel && nextPosVel.position && typeof nextPosVel.position !== 'boolean') {
    const gmstNext = satellite.gstime(nextDate);
    const ecfNext = satellite.eciToEcf(nextPosVel.position, gmstNext);
    const lookNext = satellite.ecfToLookAngles(observerGd, ecfNext);
    rangeRateKmS = lookNext.rangeSat - lookAngles.rangeSat;
  }

  const vel = posVel.velocity;
  const velocityKmS = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
  const altKm = Math.max(0, geodetic.height);
  const elevationDeg = satellite.radiansToDegrees(lookAngles.elevation);
  const azimuthDeg = (satellite.radiansToDegrees(lookAngles.azimuth) + 360) % 360;

  const rho = Math.acos(Math.min(1, EARTH_RADIUS_KM / (EARTH_RADIUS_KM + altKm)));
  const footprintRadiusKm = rho * EARTH_RADIUS_KM;

  const inclinationDeg = satellite.radiansToDegrees(satrec.inclo);
  const meanMotionRadMin = satrec.no;
  const orbitalPeriodMin = meanMotionRadMin > 0 ? (2 * Math.PI) / meanMotionRadMin : 0;

  const satLat = satellite.radiansToDegrees(geodetic.latitude);
  const satLon = satellite.radiansToDegrees(geodetic.longitude);
  const groundDistanceKm = haversineDistanceKm(observer.lat, observer.lon, satLat, satLon);

  return {
    id: sat.id,
    lat: satLat,
    lon: satLon,
    altKm,
    velocityKmS,
    azimuthDeg,
    elevationDeg,
    rangeKm: lookAngles.rangeSat,
    groundDistanceKm,
    rangeRateKmS,
    footprintRadiusKm,
    inclinationDeg,
    orbitalPeriodMin,
    isVisible: elevationDeg > 0,
    valid: true,
  };
}

export function computeGroundTrack(
  sat: SatelliteTle,
  centerDate: Date,
  minutesBefore = 42,
  minutesAfter = 52,
  stepSec = 40
): OrbitalTrackPoint[][] {
  const satrec = buildSatRec(sat);
  const segments: OrbitalTrackPoint[][] = [];
  let current: OrbitalTrackPoint[] = [];

  for (let offset = -minutesBefore * 60; offset <= minutesAfter * 60; offset += stepSec) {
    const t = new Date(centerDate.getTime() + offset * 1000);
    const posVel = satellite.propagate(satrec, t);
    if (!posVel || !posVel.position || typeof posVel.position === 'boolean') continue;
    const gmst = satellite.gstime(t);
    const gd = satellite.eciToGeodetic(posVel.position, gmst);
    const lat = satellite.radiansToDegrees(gd.latitude);
    const lon = satellite.radiansToDegrees(gd.longitude);

    if (current.length > 0) {
      const prev = current[current.length - 1];
      if (Math.abs(lon - prev.lon) > 150) {
        segments.push(current);
        current = [];
      }
    }
    current.push({ lat, lon });
  }
  if (current.length > 0) {
    segments.push(current);
  }
  return segments;
}

export function computeElevationCurve(
  sat: SatelliteTle,
  observer: NzStation,
  startDate: Date,
  minutesAhead = 120,
  stepMin = 2
): ElevationCurvePoint[] {
  const satrec = buildSatRec(sat);
  const observerGd = {
    longitude: satellite.degreesToRadians(observer.lon),
    latitude: satellite.degreesToRadians(observer.lat),
    height: observer.altKm,
  };
  const points: ElevationCurvePoint[] = [];

  for (let m = 0; m <= minutesAhead; m += stepMin) {
    const t = new Date(startDate.getTime() + m * 60 * 1000);
    const posVel = satellite.propagate(satrec, t);
    if (!posVel || !posVel.position || typeof posVel.position === 'boolean') continue;
    const gmst = satellite.gstime(t);
    const ecf = satellite.eciToEcf(posVel.position, gmst);
    const look = satellite.ecfToLookAngles(observerGd, ecf);
    points.push({
      timeLabel: t.toLocaleTimeString('en-NZ', { hour12: false, hour: '2-digit', minute: '2-digit' }),
      offsetMin: m,
      elevationDeg: Number(satellite.radiansToDegrees(look.elevation).toFixed(1)),
      rangeKm: Math.round(look.rangeSat),
    });
  }
  return points;
}

export function predictNextPasses(
  sat: SatelliteTle,
  observer: NzStation,
  startDate: Date,
  hoursAhead = 24,
  minMaxElevation = 8
): SatellitePass[] {
  const satrec = buildSatRec(sat);
  const observerGd = {
    longitude: satellite.degreesToRadians(observer.lon),
    latitude: satellite.degreesToRadians(observer.lat),
    height: observer.altKm,
  };

  const stepSec = 20;
  const totalSteps = Math.floor((hoursAhead * 3600) / stepSec);
  const passes: SatellitePass[] = [];

  let inPass = false;
  let aosTime = startDate;
  let aosAzimuthDeg = 0;
  let tcaTime = startDate;
  let maxEl = -90;
  let curPoints: SkyPlotPoint[] = [];

  for (let i = 0; i <= totalSteps; i++) {
    const t = new Date(startDate.getTime() + i * stepSec * 1000);
    const posVel = satellite.propagate(satrec, t);
    if (!posVel || !posVel.position || typeof posVel.position === 'boolean') continue;
    const gmst = satellite.gstime(t);
    const ecf = satellite.eciToEcf(posVel.position, gmst);
    const look = satellite.ecfToLookAngles(observerGd, ecf);
    const el = satellite.radiansToDegrees(look.elevation);
    const az = (satellite.radiansToDegrees(look.azimuth) + 360) % 360;

    if (el > 0 && !inPass) {
      inPass = true;
      aosTime = t;
      aosAzimuthDeg = az;
      tcaTime = t;
      maxEl = el;
      curPoints = [{ azimuthDeg: az, elevationDeg: el, time: t }];
    } else if (el > 0 && inPass) {
      if (i % 2 === 0) {
        curPoints.push({ azimuthDeg: az, elevationDeg: el, time: t });
      }
      if (el > maxEl) {
        maxEl = el;
        tcaTime = t;
      }
    } else if (el <= 0 && inPass) {
      inPass = false;
      curPoints.push({ azimuthDeg: az, elevationDeg: 0, time: t });
      const durationSec = Math.round((t.getTime() - aosTime.getTime()) / 1000);
      if (maxEl >= minMaxElevation && durationSec >= 60) {
        passes.push({
          aosTime,
          tcaTime,
          losTime: t,
          maxElevationDeg: maxEl,
          durationSec,
          aosAzimuthDeg,
          losAzimuthDeg: az,
          points: curPoints,
        });
        if (passes.length >= 6) break;
      }
      curPoints = [];
    }
  }
  return passes;
}

export function formatCoord(value: number, posLabel: string, negLabel: string): string {
  const abs = Math.abs(value).toFixed(2);
  return `${abs}° ${value >= 0 ? posLabel : negLabel}`;
}

export function formatRemaining(ms: number): string {
  if (ms <= 0) return 'Expired';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${String(hrs).padStart(2, '0')}h`;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}
