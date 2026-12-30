/** The greeting of the start page for an hour of the day, German or English. */
export function greetingAt(hour: number, german: boolean): string {
    if (hour < 5) return german ? 'Gute Nacht!' : 'Good night!';
    if (hour < 11) return german ? 'Guten Morgen!' : 'Good morning!';
    if (hour < 18) return german ? 'Guten Tag!' : 'Good afternoon!';
    return german ? 'Guten Abend!' : 'Good evening!';
}
