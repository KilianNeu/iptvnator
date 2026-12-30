import { greetingAt } from './dashboard-greeting';

describe('greetingAt', () => {
    it.each([
        [2, 'Gute Nacht!'],
        [7, 'Guten Morgen!'],
        [14, 'Guten Tag!'],
        [20, 'Guten Abend!'],
    ])('greets at %i o’clock', (hour, text) => {
        expect(greetingAt(hour, true)).toBe(text);
    });

    it('greets in English elsewhere', () => {
        expect(greetingAt(20, false)).toBe('Good evening!');
    });
});
