import {MeetingImpl} from '@swimresults/angular';
import {CREATE_STEPS, previousMeetingOptions} from './meeting-create.functions';

describe('meeting-create functions', () => {
    const meeting = (id: string, start: string) => new MeetingImpl({_id: id, meet_id: id.toUpperCase(), date_start: start} as never);

    it('lists own meetings first, newest first, without duplicates', () => {
        const own = [meeting('a', '2025-01-01'), meeting('b', '2026-01-01')];
        const all = [meeting('b', '2026-01-01'), meeting('c', '2024-01-01'), meeting('d', '2026-06-01')];
        const options = previousMeetingOptions(own, all);
        expect(options.managed.map(m => m._id)).toEqual(['b', 'a']);
        expect(options.others.map(m => m._id)).toEqual(['d', 'c']);
    });

    it('ends with the form and the summary', () => {
        expect(CREATE_STEPS.slice(-2)).toEqual(['details', 'done']);
    });
});
