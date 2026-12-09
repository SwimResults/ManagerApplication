// OSM6 encoder: builds transmissions the way a Swiss Timing Quantum system sends them, so another
// SwimResults Manager (OMEGA page, parser mode OSM6) or other OSM6 receivers can read them.
// Byte layout follows the real capture in docs/protocols/samples/osm6-example-heat.txt and the field
// table in docs/protocols/omega-osm6.md. Times use ALGE units (1/10000 s), like the rest of the app.

export const OSM6_SOH = 0x01;
export const OSM6_STX = 0x02;
export const OSM6_EOT = 0x04;
export const OSM6_HOME = 0x08;
export const OSM6_DC2 = 0x12;
export const OSM6_DC4 = 0x14;

/** 0 = Ready, 1 = Official end, 2 = Online time. */
export type Osm6MessageType = '0' | '1' | '2';
/** S = Start, I = Split, A = Finish, ' ' = none (Ready, Official end). */
export type Osm6TimeKind = 'S' | 'I' | 'A' | ' ';

export interface Osm6Header {
    messageType: Osm6MessageType;
    timeKind: Osm6TimeKind;
    /** Used lanes, 1–10. Other numbers are left out of the bitmask. */
    lanes: number[];
    /** Number of laps of the race (field EE). */
    laps: number;
    /** 1–999 */
    event: number;
    /** 1–99 */
    heat: number;
    /** 0 = blank */
    rank: number;
}

/** Width of the time field in Part 2 ("Hh:Mm:Ss.dc"). */
const TIME_FIELD_WIDTH = 11;

export const OSM6_MAX_EVENT = 999;
export const OSM6_MAX_HEAT = 99;
export const OSM6_MAX_LAP = 99;

/** The lane field is one character, so only lanes 0–9 can be sent. */
export function isOsm6Lane(lane: number): boolean {
    return Number.isInteger(lane) && lane >= 0 && lane <= 9;
}

export function osm6Heartbeat(): number[] {
    return [OSM6_SOH, OSM6_DC2, '9'.charCodeAt(0), OSM6_DC4, 'T'.charCodeAt(0), 'P'.charCodeAt(0), OSM6_EOT];
}

/** Part 1: `[SOH][STX][HOME]ABCDDEEFFFGG¬¬HH[EOT]`. */
export function osm6Part1(header: Osm6Header): number[] {
    const text = header.messageType
        + header.timeKind
        + ' '
        + osm6LaneMask(header.lanes)
        + rightAligned(header.laps, 2)
        + zeroPadded(header.event, 3)
        + zeroPadded(header.heat, 2)
        + '  '
        + rightAligned(header.rank, 2);
    return frame([OSM6_STX, OSM6_HOME], text);
}

/** Part 2 with a lane time: `[SOH][STX][HOME]JKK[STX]Hh:Mm:Ss.dc¬[EOT]`. */
export function osm6LaneTime(lane: number, lap: number, time: number): number[] {
    return part2(String(lane), rightAligned(lap, 2), formatOsm6Time(time));
}

/** Part 2 after a start header: the start's time of day, which receivers don't use as race time. */
export function osm6StartTimeOfDay(at: Date): number[] {
    const pad = (n: number) => n.toString().padStart(2, '0');
    const hundredths = Math.floor(at.getMilliseconds() / 10);
    // The capture writes the time of day as "08.56:45.84".
    const text = `${pad(at.getHours())}.${pad(at.getMinutes())}:${pad(at.getSeconds())}.${pad(hundredths)}`;
    return part2(' ', '  ', text);
}

/** Part 2 without lane and time, sent after Ready and Official end headers. */
export function osm6BlankPart2(): number[] {
    return part2(' ', '  ', '');
}

/**
 * Used-lanes bitmask, two characters. Bits 7–5 are always 001; the first character holds lanes 1–5,
 * the second lanes 6–10, lowest lane in bit 4 (lanes 1–4 give ">" and " " as in the capture).
 */
export function osm6LaneMask(lanes: number[]): string {
    let first = 0x20;
    let second = 0x20;
    for (const lane of new Set(lanes)) {
        if (lane >= 1 && lane <= 5) first |= 1 << (5 - lane);
        else if (lane >= 6 && lane <= 10) second |= 1 << (10 - lane);
    }
    return String.fromCharCode(first, second);
}

/**
 * ALGE units as the 11-character OSM6 time field, right-aligned, leading parts blank:
 * "      43.27", "    1:36.44", " 1:02:03.40". Truncated to hundredths, as timing systems do.
 */
export function formatOsm6Time(time: number): string {
    const hundredthsTotal = Math.max(0, Math.floor(time / 100));
    const hundredths = hundredthsTotal % 100;
    const totalSeconds = Math.floor(hundredthsTotal / 100);
    const seconds = totalSeconds % 60;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const minutes = totalMinutes % 60;
    const hours = Math.floor(totalMinutes / 60);

    const pad = (n: number) => n.toString().padStart(2, '0');
    let text: string;
    if (hours > 0) text = `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(hundredths)}`;
    else if (minutes > 0) text = `${minutes}:${pad(seconds)}.${pad(hundredths)}`;
    else text = `${seconds}.${pad(hundredths)}`;
    return text.padStart(TIME_FIELD_WIDTH, ' ');
}

/** Readable form for logs, same labels as docs/protocols/omega-osm6.md (`[SOH]`, `¬` for space, …). */
export function osm6Notation(bytes: number[]): string {
    const labels: Record<number, string> = {
        [OSM6_SOH]: '[SOH]', [OSM6_STX]: '[STX]', [OSM6_EOT]: '[EOT]', [OSM6_HOME]: '[HOME]',
        0x10: '[LF]', [OSM6_DC2]: '[DC2]', [OSM6_DC4]: '[DC4]', 0x20: '¬'
    };
    return bytes.map(b => labels[b] ?? String.fromCharCode(b)).join('');
}

function part2(lane: string, lap: string, time: string): number[] {
    // The spec puts [LF] after [HOME]; real devices leave it out, so this does too.
    return frame([OSM6_STX, OSM6_HOME], lane + lap, [OSM6_STX], time.padStart(TIME_FIELD_WIDTH, ' ') + ' ');
}

function frame(prefix: number[], text: string, separator: number[] = [], rest = ''): number[] {
    return [OSM6_SOH, ...prefix, ...ascii(text), ...separator, ...ascii(rest), OSM6_EOT];
}

function ascii(text: string): number[] {
    return Array.from(text, c => c.charCodeAt(0) & 0x7f);
}

function rightAligned(value: number, width: number): string {
    return value > 0 ? String(Math.floor(value)).padStart(width, ' ').slice(-width) : ' '.repeat(width);
}

function zeroPadded(value: number, width: number): string {
    return String(Math.max(0, Math.floor(value))).padStart(width, '0').slice(-width);
}
