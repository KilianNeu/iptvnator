import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    signal,
} from '@angular/core';
import { SettingsStore } from '@iptvnator/services';
import {
    type ExternalRating,
    type MdblistMediaType,
    MdblistRatingsService,
} from '@iptvnator/shared/tmdb-runtime';
import { MetaChipComponent } from '@iptvnator/ui/components';

const NAMES: Record<ExternalRating['source'], string> = {
    imdb: 'IMDb',
    tomatoes: 'RT',
    metacritic: 'Metacritic',
    letterboxd: 'Letterboxd',
};

/**
 * MDBList scores in the hero's tag row. The provider's own score (`fallback`)
 * stays until a real IMDb score replaces it.
 */
@Component({
    selector: 'app-external-ratings',
    imports: [MetaChipComponent],
    template: `
        @if (fallback() && !hasImdb()) {
            <app-meta-chip variant="rating">★ {{ fallback() }}</app-meta-chip>
        }
        @for (rating of ratings(); track rating.source) {
            <app-meta-chip
                variant="rating"
                [attr.data-test-id]="'rating-' + rating.source"
                >{{ label(rating) }}</app-meta-chip
            >
        }
    `,
    styles: ':host { display: contents; }',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExternalRatingsComponent {
    private readonly mdblist = inject(MdblistRatingsService);
    private readonly settings = inject(SettingsStore);

    readonly mediaType = input.required<MdblistMediaType>();
    readonly tmdbId = input<string | number | null | undefined>();
    readonly fallback = input<string | number | null | undefined>();

    protected readonly ratings = signal<ExternalRating[]>([]);
    protected readonly hasImdb = computed(() =>
        this.ratings().some((rating) => rating.source === 'imdb')
    );

    constructor() {
        effect((onCleanup) => {
            const mediaType = this.mediaType();
            const id = Number(this.tmdbId());
            this.mdblist.apiKey();
            this.ratings.set([]);
            if (!Number.isSafeInteger(id) || id <= 0) return;
            let current = true;
            onCleanup(() => (current = false));
            void this.mdblist.getRatings(mediaType, id).then((ratings) => {
                if (current) this.ratings.set(ratings);
            });
        });
    }

    protected label({ source, value }: ExternalRating): string {
        if (source === 'tomatoes') return `${NAMES[source]} ${value} %`;
        const digits = source === 'metacritic' ? 0 : 1;
        return `${NAMES[source]} ${value.toLocaleString(
            this.settings.language(),
            { minimumFractionDigits: digits, maximumFractionDigits: digits }
        )}`;
    }
}
