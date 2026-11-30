import {MeetingImpl} from '@swimresults/angular';

/** Steps of the guided creation, in order. */
export const CREATE_STEPS = ['intro', 'kind', 'details', 'done'] as const;
export type CreateStep = typeof CREATE_STEPS[number];

/**
 * Meetings that can be continued: the user's own first, then the other public ones; each newest first and without
 * duplicates (a managed meeting is often public too).
 */
export function previousMeetingOptions(managed: MeetingImpl[], publicMeetings: MeetingImpl[]): {managed: MeetingImpl[], others: MeetingImpl[]} {
    const newestFirst = (a: MeetingImpl, b: MeetingImpl) => (b.date_start ?? '').localeCompare(a.date_start ?? '');
    const managedIds = new Set(managed.map(m => m._id));
    return {
        managed: [...managed].sort(newestFirst),
        others: publicMeetings.filter(m => !managedIds.has(m._id)).sort(newestFirst),
    };
}
