import React from 'react';
import type { SatelliteLiveState, SatellitePass } from '../types';

export function PolarSkyPlot({
  liveState,
  nextPass,
  color = '#38BDF8',
  stationName,
}: {
  liveState?: SatelliteLiveState;
  nextPass?: SatellitePass;
  color?: string;
  stationName: string;
}) {
  const size = 220;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 84;

  const toXY = (azDeg: number, elDeg: number) => {
    const r = maxR * (1 - Math.max(0, Math.min(90, elDeg)) / 90);
    const rad = ((azDeg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const passPath =
    nextPass && nextPass.points.length > 1
      ? nextPass.points
          .map((pt, i) => {
            const p = toXY(pt.azimuthDeg, pt.elevationDeg);
            return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  const aosPt = nextPass ? toXY(nextPass.aosAzimuthDeg, 0) : null;
  const losPt = nextPass ? toXY(nextPass.losAzimuthDeg, 0) : null;
  const satPt = liveState?.valid && liveState.isVisible ? toXY(liveState.azimuthDeg, liveState.elevationDeg) : null;

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="h-52 w-52 select-none"
        role="img"
        aria-label={`Polar sky plot over ${stationName}`}
      >
        {/* Horizon & Elevation Rings */}
        {[0, 30, 60].map((el) => {
          const r = maxR * (1 - el / 90);
          return (
            <g key={el}>
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeWidth={el === 0 ? 1.2 : 0.7}
                strokeDasharray={el === 0 ? undefined : '3 3'}
              />
              {el > 0 && (
                <text
                  x={cx + 3}
                  y={cy - r + 10}
                  className="fill-slate-400 dark:fill-slate-500"
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {el}°
                </text>
              )}
            </g>
          );
        })}

        {/* Azimuth Crosshairs */}
        <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} className="stroke-slate-300 dark:stroke-slate-800" strokeWidth={0.8} />
        <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} className="stroke-slate-300 dark:stroke-slate-800" strokeWidth={0.8} />

        {/* Cardinal Labels */}
        <text x={cx} y={cy - maxR - 8} textAnchor="middle" className="fill-slate-600 dark:fill-slate-300" fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">N</text>
        <text x={cx + maxR + 10} y={cy + 3.5} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400" fontSize="10" fontFamily="JetBrains Mono, monospace">E</text>
        <text x={cx} y={cy + maxR + 14} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400" fontSize="10" fontFamily="JetBrains Mono, monospace">S</text>
        <text x={cx - maxR - 11} y={cy + 3.5} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400" fontSize="10" fontFamily="JetBrains Mono, monospace">W</text>

        {/* Next Pass Arc */}
        {passPath && (
          <path
            d={passPath}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeOpacity={0.85}
          />
        )}

        {/* AOS & LOS markers */}
        {aosPt && (
          <g transform={`translate(${aosPt.x}, ${aosPt.y})`}>
            <circle r={3.5} fill="#10B981" />
            <text x={5} y={-4} fill="#10B981" fontSize="8" fontFamily="JetBrains Mono, monospace">AOS</text>
          </g>
        )}
        {losPt && (
          <g transform={`translate(${losPt.x}, ${losPt.y})`}>
            <circle r={3.5} fill="#F59E0B" />
            <text x={5} y={9} fill="#F59E0B" fontSize="8" fontFamily="JetBrains Mono, monospace">LOS</text>
          </g>
        )}

        {/* Live Satellite Position */}
        {satPt && (
          <g transform={`translate(${satPt.x}, ${satPt.y})`}>
            <circle r={7} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={1.2} />
            <circle r={3.2} fill={color} />
          </g>
        )}
      </svg>

      <div className="mt-1 text-center font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
        {liveState?.isVisible
          ? `Live Az ${liveState.azimuthDeg.toFixed(0)}° · El ${liveState.elevationDeg.toFixed(0)}°`
          : nextPass
            ? `Next pass peaks at ${nextPass.maxElevationDeg.toFixed(1)}°`
            : 'Below horizon'}
      </div>
    </div>
  );
}
