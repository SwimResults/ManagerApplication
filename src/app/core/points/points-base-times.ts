// World Aquatics points base times (the time that scores 1000 points), in seconds.
// Source: "World Aquatics Points - Base Times SCM and LCM 2026" (worldaquatics.com/swimming/points, file
// Points-Base-times-SCM-and-LCM-2026_09.2026.pdf). Add each new season's table here; see docs/display.md "Points".
// Keys: "<distance> <STYLE>" for individual events, "<count>x<distance> <STYLE>" for relays; STYLE as in the API.

export type PointsCourse = 'LCM' | 'SCM';
export type PointsGender = 'MALE' | 'FEMALE' | 'MIXED';

export interface BaseTimeTable {
  course: PointsCourse;
  /** Name of the table, e.g. "SCM 2026". */
  name: string;
  /** Validity period, ISO dates (inclusive). */
  validFrom: string;
  validTo: string;
  times: Record<PointsGender, Record<string, number>>;
}

export const BASE_TIME_TABLES: readonly BaseTimeTable[] = [
  {
    course: 'SCM',
    name: 'SCM 2026',
    validFrom: '2026-09-01',
    validTo: '2027-08-31',
    times: {
      MALE: {
        '50 FREESTYLE': 19.90, '100 FREESTYLE': 44.84, '200 FREESTYLE': 98.61, '400 FREESTYLE': 212.25,
        '800 FREESTYLE': 440.46, '1500 FREESTYLE': 846.88,
        '50 BACKSTROKE': 22.11, '100 BACKSTROKE': 48.16, '200 BACKSTROKE': 105.12,
        '50 BREASTSTROKE': 24.95, '100 BREASTSTROKE': 55.28, '200 BREASTSTROKE': 119.52,
        '50 BUTTERFLY': 21.32, '100 BUTTERFLY': 47.68, '200 BUTTERFLY': 106.85,
        '100 MEDLEY': 49.28, '200 MEDLEY': 108.88, '400 MEDLEY': 234.81,
        '4x50 FREESTYLE': 81.80, '4x100 FREESTYLE': 181.66, '4x200 FREESTYLE': 400.51,
        '4x50 MEDLEY': 89.72, '4x100 MEDLEY': 198.68,
      },
      FEMALE: {
        '50 FREESTYLE': 22.83, '100 FREESTYLE': 49.93, '200 FREESTYLE': 109.36, '400 FREESTYLE': 230.25,
        '800 FREESTYLE': 474.00, '1500 FREESTYLE': 908.24,
        '50 BACKSTROKE': 25.23, '100 BACKSTROKE': 54.02, '200 BACKSTROKE': 117.33,
        '50 BREASTSTROKE': 28.37, '100 BREASTSTROKE': 62.36, '200 BREASTSTROKE': 132.50,
        '50 BUTTERFLY': 23.72, '100 BUTTERFLY': 52.71, '200 BUTTERFLY': 119.32,
        '100 MEDLEY': 55.11, '200 MEDLEY': 121.63, '400 MEDLEY': 255.48,
        '4x50 FREESTYLE': 92.50, '4x100 FREESTYLE': 205.01, '4x200 FREESTYLE': 450.13,
        '4x50 MEDLEY': 102.35, '4x100 MEDLEY': 220.41,
      },
      MIXED: {
        '4x50 FREESTYLE': 87.26, '4x50 MEDLEY': 95.15,
      },
    },
  },
  {
    course: 'LCM',
    name: 'LCM 2026',
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    times: {
      MALE: {
        '50 FREESTYLE': 20.91, '100 FREESTYLE': 46.40, '200 FREESTYLE': 102.00, '400 FREESTYLE': 219.96,
        '800 FREESTYLE': 452.12, '1500 FREESTYLE': 870.67,
        '50 BACKSTROKE': 23.55, '100 BACKSTROKE': 51.60, '200 BACKSTROKE': 111.92,
        '50 BREASTSTROKE': 25.95, '100 BREASTSTROKE': 56.88, '200 BREASTSTROKE': 125.48,
        '50 BUTTERFLY': 22.27, '100 BUTTERFLY': 49.45, '200 BUTTERFLY': 110.34,
        '200 MEDLEY': 112.69, '400 MEDLEY': 242.50,
        '4x100 FREESTYLE': 188.24, '4x200 FREESTYLE': 418.55, '4x100 MEDLEY': 206.78,
      },
      FEMALE: {
        '50 FREESTYLE': 23.61, '100 FREESTYLE': 51.71, '200 FREESTYLE': 112.23, '400 FREESTYLE': 234.18,
        '800 FREESTYLE': 484.12, '1500 FREESTYLE': 920.48,
        '50 BACKSTROKE': 26.86, '100 BACKSTROKE': 57.13, '200 BACKSTROKE': 123.14,
        '50 BREASTSTROKE': 29.16, '100 BREASTSTROKE': 64.13, '200 BREASTSTROKE': 137.55,
        '50 BUTTERFLY': 24.43, '100 BUTTERFLY': 54.60, '200 BUTTERFLY': 121.81,
        '200 MEDLEY': 125.70, '400 MEDLEY': 263.65,
        '4x100 FREESTYLE': 207.96, '4x200 FREESTYLE': 457.50, '4x100 MEDLEY': 229.34,
      },
      MIXED: {
        '4x100 FREESTYLE': 198.48, '4x100 MEDLEY': 217.43,
      },
    },
  },
];
