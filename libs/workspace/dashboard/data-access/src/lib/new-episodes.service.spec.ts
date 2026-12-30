import type { XtreamSerieEpisode } from '@iptvnator/shared/interfaces';
import { newEpisodes } from './new-episodes.service';

const DAY = 86_400_000;
const NOW = Date.parse('2026-06-30T12:00:00Z');
const at = (...daysAgo: number[]) =>
    daysAgo.map(
        (days) =>
            ({ added: String((NOW - days * DAY) / 1000) }) as XtreamSerieEpisode
    );

describe('newEpisodes', () => {
    it('counts what was added after the last visit', () => {
        expect(newEpisodes(at(100, 9, 2, 1), NOW - 5 * DAY, NOW)).toEqual({
            count: 2,
            newestAt: NOW - DAY,
        });
        expect(newEpisodes(at(100, 9), NOW - 5 * DAY, NOW).count).toBe(0);
    });

    it('takes the last two weeks without a visit', () => {
        expect(newEpisodes(at(100, 20, 9, 2), NaN, NOW).count).toBe(2);
    });

    it('does not bring back the backlog of a series left alone', () => {
        expect(
            newEpisodes(at(400, 100, 80, 30), NOW - 300 * DAY, NOW).count
        ).toBe(1);
    });

    it('has no news for a series that is new as a whole', () => {
        expect(newEpisodes(at(3, 3, 2), NaN, NOW).count).toBe(0);
    });

    it('ignores episodes without a usable date', () => {
        const odd = [{ added: '' }, { added: 'x' }, {}] as XtreamSerieEpisode[];
        expect(newEpisodes(odd, NaN, NOW).count).toBe(0);
    });
});
