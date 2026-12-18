import React from 'react';
import { ArtLayer } from './ArtLayer';
import './GarageBuilding.css';

/*
 * The Garage card: a two-bay service garage in line art, like the /garage
 * page. At rest the roll-up doors are part way down over the cars' outlines.
 * On hover (and always on stacked layouts) the doors go up, the bays light,
 * the cars fill with colour and the pole sign's neon comes on.
 *
 * Drawn on a 1000 x 560 canvas. The cars are ordinary card art layers placed
 * in the bay openings, so a car's art can be swapped without touching the
 * building.
 */

const W = 1000;
const H = 560;
const FLOOR = 520;
const OPEN_TOP = 236;

interface Bay {
  id: string;
  name: string;
  /** Left edge of the door opening. */
  x: number;
  outline: string;
  colored: string;
  /** Art size in px, for its aspect ratio. */
  art: [number, number];
  /** Drawn width of the car in the bay. The AZ-1 is a kei car, so it sits smaller. */
  carWidth: number;
}

const OPEN_W = 300;

const BAYS: Bay[] = [
  {
    id: 'a40',
    name: 'Austin A40 Devon',
    x: 70,
    outline: '/assets/projects/a40-austin/outline.svg',
    colored: '/assets/projects/a40-austin/colored.svg',
    art: [1205, 757],
    carWidth: 272,
  },
  {
    id: 'az1',
    name: 'Autozam AZ-1',
    x: 430,
    outline: '/assets/garage/autozam/outline.svg',
    colored: '/assets/garage/autozam/colored.svg',
    art: [1279, 873],
    carWidth: 240,
  },
];

const pct = (v: number, of: number) => `${(100 * v) / of}%`;

/** Door slats and its window strip, drawn at the closed position. */
const Door: React.FC<{ x: number }> = ({ x }) => {
  const h = FLOOR - OPEN_TOP;
  const slats = Array.from({ length: Math.floor(h / 22) }, (_, i) => OPEN_TOP + 22 * (i + 1));
  return (
    <g className="gb-door">
      <rect x={x} y={OPEN_TOP} width={OPEN_W} height={h} className="gb-door-panel" />
      {slats.map((y) => <line key={y} x1={x} x2={x + OPEN_W} y1={y} y2={y} className="gb-door-slat" />)}
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={i} x={x + 18 + i * 46} y={FLOOR - 74} width={34} height={12} className="gb-door-window" />
      ))}
      <rect x={x + OPEN_W / 2 - 18} y={FLOOR - 24} width={36} height={6} rx={3} className="gb-door-handle" />
    </g>
  );
};

type CarArt = Pick<Bay, 'outline' | 'colored' | 'art' | 'carWidth'>;

/** `cars` swaps in other art for a bay's car, by bay id ('a40', 'az1'). */
export const GarageBuilding: React.FC<{ cars?: Record<string, CarArt> }> = ({ cars = {} }) => {
  const bays = BAYS.map((bay) => ({ ...bay, ...cars[bay.id] }));
  return (
  <div className="gb-frame">
  <div className="gb" style={{ aspectRatio: `${W} / ${H}`, width: `min(100cqw, 100cqh * ${W / H})` }}>
    {/* Building shell and the lit bay interiors, behind the cars. */}
    <svg className="gb-layer" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <defs>
        <radialGradient id="gb-bay-light" cx="50%" cy="8%" r="95%">
          <stop offset="0" stopColor="#ffe2a8" stopOpacity="0.5" />
          <stop offset="0.5" stopColor="#c9a56a" stopOpacity="0.16" />
          <stop offset="1" stopColor="#0f172a" stopOpacity="0" />
        </radialGradient>
        <pattern id="gb-hazard" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="8" height="16" className="gb-hazard-stripe" />
        </pattern>
      </defs>

      {/* Rooftop unit, parapet and walls */}
      <path className="gb-line gb-faint" d="M130 96 V70 H210 V96 M222 96 V82 H252 V96" />
      <rect x={30} y={96} width={740} height={14} className="gb-line gb-fill" />
      <rect x={40} y={110} width={720} height={FLOOR - 110} className="gb-line gb-wall" />
      <line x1={400} x2={400} y1={110} y2={FLOOR} className="gb-line" />

      {bays.map((bay, i) => (
        <g key={bay.id}>
          {/* Bay name on the fascia */}
          <text x={bay.x + OPEN_W / 2} y={158} className="gb-bay-name">{bay.name}</text>
          <text x={bay.x} y={212} className="gb-stencil">{`BAY 0${i + 1}`}</text>
          {/* Wall lamp */}
          <path className="gb-line" d={`M${bay.x + OPEN_W / 2} 186 V200 M${bay.x + OPEN_W / 2 - 14} 212 A14 10 0 0 1 ${bay.x + OPEN_W / 2 + 14} 212 Z`} />
          <ellipse cx={bay.x + OPEN_W / 2} cy={214} rx={26} ry={8} className="gb-lamp-glow" />
          {/* Opening: dark interior, warm light when open */}
          <rect x={bay.x} y={OPEN_TOP} width={OPEN_W} height={FLOOR - OPEN_TOP} className="gb-interior" />
          <rect x={bay.x} y={OPEN_TOP} width={OPEN_W} height={FLOOR - OPEN_TOP} fill="url(#gb-bay-light)" className="gb-bay-light" />
          <line x1={bay.x + 40} x2={bay.x + OPEN_W - 40} y1={OPEN_TOP + 14} y2={OPEN_TOP + 14} className="gb-tube" />
          {/* Hazard-striped jambs */}
          <rect x={bay.x - 10} y={OPEN_TOP} width={10} height={FLOOR - OPEN_TOP} fill="url(#gb-hazard)" className="gb-jamb" />
          <rect x={bay.x + OPEN_W} y={OPEN_TOP} width={10} height={FLOOR - OPEN_TOP} fill="url(#gb-hazard)" className="gb-jamb" />
          <rect x={bay.x - 10} y={OPEN_TOP - 8} width={OPEN_W + 20} height={FLOOR - OPEN_TOP + 8} className="gb-line" fill="none" />
        </g>
      ))}

      {/* Pole sign, SERVICE panel, tyres and an oil drum */}
      <line x1={880} x2={880} y1={196} y2={FLOOR} className="gb-line" />
      <rect x={828} y={226} width={104} height={26} className="gb-line gb-fill" />
      <text x={880} y={244} className="gb-service">SERVICE</text>
      {/* Three tyres lying flat, one leaning, and an oil drum */}
      {[506, 488, 470].map((y) => (
        <g key={y}>
          <ellipse cx={816} cy={y} rx={30} ry={7} className="gb-line gb-faint gb-fill" />
          <ellipse cx={816} cy={y} rx={14} ry={3} className="gb-line gb-faint" />
        </g>
      ))}
      <ellipse cx={852} cy={500} rx={8} ry={19} className="gb-line gb-faint gb-fill" transform="rotate(-12 852 500)" />
      <path className="gb-line gb-faint gb-fill" d="M914 468 V516 A22 5 0 0 0 958 516 V468 Z" />
      <ellipse cx={936} cy={468} rx={22} ry={5} className="gb-line gb-faint gb-fill" />
      <path className="gb-line gb-faint" d="M914 484 A22 5 0 0 0 958 484 M914 502 A22 5 0 0 0 958 502" />
      <line x1={20} x2={980} y1={FLOOR} y2={FLOOR} className="gb-line" />
    </svg>

    {/* Cars, parked on the bay floors */}
    {bays.map((bay) => {
      const h = (bay.carWidth * bay.art[1]) / bay.art[0];
      const left = bay.x + (OPEN_W - bay.carWidth) / 2;
      return (
        <div
          key={bay.id}
          className={`gb-car gb-car--${bay.id}`}
          style={{ left: pct(left, W), top: pct(FLOOR - 6 - h, H), width: pct(bay.carWidth, W), height: pct(h, H) }}
        >
          <ArtLayer layer="foreground" src={bay.colored} alt={bay.name} style={{ objectPosition: 'bottom' }} />
          <ArtLayer layer="background" src={bay.outline} alt="" style={{ objectPosition: 'bottom' }} />
        </div>
      );
    })}

    {/* Doors (in front of the cars) and the neon sign */}
    <svg className="gb-layer gb-front" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <defs>
        {bays.map((bay) => (
          <clipPath key={bay.id} id={`gb-clip-${bay.id}`}>
            <rect x={bay.x} y={OPEN_TOP} width={OPEN_W} height={FLOOR - OPEN_TOP} />
          </clipPath>
        ))}
        <filter id="gb-neon" x="-30%" y="-60%" width="160%" height="220%">
          <feGaussianBlur stdDeviation="5" result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      {bays.map((bay) => (
        <g key={bay.id} clipPath={`url(#gb-clip-${bay.id})`}>
          <Door x={bay.x} />
        </g>
      ))}
      <rect x={800} y={118} width={160} height={78} rx={8} className="gb-line gb-fill gb-sign-box" />
      <g className="gb-neon">
        <text x={880} y={146} className="gb-neon-small">THE</text>
        <text x={880} y={182} className="gb-neon-big">GARAGE</text>
      </g>
      <g className="gb-neon gb-neon--lit" filter="url(#gb-neon)">
        <text x={880} y={146} className="gb-neon-small">THE</text>
        <text x={880} y={182} className="gb-neon-big">GARAGE</text>
      </g>
    </svg>
  </div>
  </div>
);
};
