import {
    catalogItemYear,
    catalogYearLabel,
    catalogYearOptions,
    filterByCatalogYear,
} from './catalog-years';

describe('catalog years', () => {
    it('offers recent years, decades and the rest', () => {
        expect(catalogYearOptions(2026).map(catalogYearLabel)).toEqual([
            '2026',
            '2025',
            '2024',
            '2020–2029',
            '2010–2019',
            '2000–2009',
            '1990–1999',
            '1980–1989',
            '… 1979',
        ]);
    });

    it.each([
        [{ name: 'Film (2024)' }, 2024],
        [{ name: 'Film - 2019' }, 2019],
        [{ name: 'Blade Runner 2049' }, 0],
        [{ name: '1917' }, 0],
        [{ name: 'Serie', releaseDate: '2021-05-01' }, 2021],
        [{ year: '1999', name: 'Film (2024)' }, 1999],
        [{ name: 'Film', releaseDate: '' }, 0],
    ])('reads %j', (row, year) => expect(catalogItemYear(row)).toBe(year));

    it('keeps the span and drops unknown years', () => {
        const years = [0, 1979, 1980, 1989, 1990];
        const keep = (key: Parameters<typeof catalogYearLabel>[0]) =>
            filterByCatalogYear(years, key, (year) => year);
        expect(keep('1980-1989')).toEqual([1980, 1989]);
        expect(keep('1-1979')).toEqual([1979]);
    });
});
