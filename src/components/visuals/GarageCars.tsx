import React from 'react';
import { ArtLayer } from './ArtLayer';

interface Car {
  id: string;
  name: string;
  outline: string;
  colored: string;
  /** Art size in px, for the aspect ratio. */
  width: number;
  height: number;
  /** Share of the card's art width; the AZ-1 is a kei car, so it sits smaller. */
  share: string;
}

const CARS: Car[] = [
  {
    id: 'a40',
    name: 'Austin A40 Devon',
    outline: '/assets/projects/a40-austin/outline.svg',
    colored: '/assets/projects/a40-austin/colored.svg',
    width: 1205,
    height: 757,
    share: '58%',
  },
  {
    id: 'az1',
    name: 'Autozam AZ-1',
    outline: '/assets/garage/autozam/outline.svg',
    colored: '/assets/garage/autozam/colored.svg',
    width: 1279,
    height: 873,
    share: '38%',
  },
];

/**
 * The Garage card: both cars parked side by side on one floor line. Each car
 * is a `[data-scroll]` part named by its id, so the card's scroll animation
 * can drive them in from opposite sides.
 */
export const GarageCars: React.FC = () => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      display: 'flex',
      alignItems: 'flex-end',
      justifyContent: 'center',
      gap: '3%',
    }}
  >
    {CARS.map((car) => (
      <div
        key={car.id}
        data-scroll={car.id}
        style={{
          position: 'relative',
          width: car.share,
          maxHeight: '100%',
          aspectRatio: `${car.width} / ${car.height}`,
        }}
      >
        <ArtLayer layer="foreground" src={car.colored} alt={car.name} style={{ objectPosition: 'bottom' }} />
        <ArtLayer layer="background" src={car.outline} alt="" style={{ objectPosition: 'bottom' }} />
      </div>
    ))}
  </div>
);
