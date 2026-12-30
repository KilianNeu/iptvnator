import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    input,
    signal,
    untracked,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { ParentalLockService, SettingsStore } from '@iptvnator/services';
import {
    HouseVerdictsService,
    type Verdict,
} from '@iptvnator/shared/tmdb-runtime';

/** Away in another player for this long: the film has probably been watched. */
const FILM_AWAY_MS = 40 * 60 * 1000;
const ANSWERS: readonly {
    id: Verdict;
    icon: string;
    de: string;
    en: string;
}[] = [
    { id: 'great', icon: 'favorite', de: 'Mega', en: 'Great' },
    { id: 'fine', icon: 'thumb_up', de: 'Okay', en: 'Okay' },
    { id: 'bad', icon: 'thumb_down', de: 'Nicht so', en: 'Not really' },
];

/**
 * "How was it?" below a film that has been started. After its
 * end the remote is on the first answer. A second press takes it back. Only
 * with the home server, which keeps the answers, and never in a kids profile.
 */
@Component({
    selector: 'app-film-verdict',
    imports: [MatIcon],
    template: `
        @if (shown()) {
            <div
                class="verdict"
                role="group"
                [attr.aria-label]="question()"
                data-testid="film-verdict"
            >
                <span class="verdict__question">{{ question() }}</span>
                @for (answer of answers; track answer.id) {
                    <button
                        type="button"
                        class="verdict__answer"
                        [class.verdict__answer--on]="given() === answer.id"
                        [attr.aria-pressed]="given() === answer.id"
                        [attr.data-testid]="'film-verdict-' + answer.id"
                        (click)="answered(answer.id)"
                    >
                        <mat-icon aria-hidden="true">{{
                            answer.icon
                        }}</mat-icon>
                        {{ german() ? answer.de : answer.en }}
                    </button>
                }
            </div>
        }
    `,
    styles: `
        .verdict {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 12px;
            margin-bottom: 20px;
        }
        .verdict__question {
            margin-right: 6px;
            font-weight: 600;
        }
        .verdict__answer {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            min-height: 44px;
            padding: 0 18px;
            border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
            border-radius: 22px;
            background: transparent;
            color: inherit;
            font: inherit;
            cursor: pointer;
        }
        .verdict__answer--on {
            border-color: var(--mat-sys-primary);
            background: var(--mat-sys-primary);
            color: var(--mat-sys-on-primary);
        }
    `,
    host: { '(window:iptvnator:foreground)': 'returned($event)' },
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FilmVerdictComponent {
    private readonly verdicts = inject(HouseVerdictsService);
    private readonly settings = inject(SettingsStore);
    private readonly lock = inject(ParentalLockService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    readonly tmdbId = input<string | number | null | undefined>();
    readonly filmTitle = input('');
    /** Some of the film has been played, on any device. */
    readonly started = input(false);
    readonly watched = input(false);
    /** A player covers the page; the question waits until it is closed. */
    readonly playing = input(false);

    protected readonly answers = ANSWERS;
    protected readonly german = computed(
        () => this.settings.language() === 'de'
    );
    protected readonly question = computed(() =>
        this.german() ? 'Wie war der Film?' : 'How was the film?'
    );
    private readonly id = computed(() => Number(this.tmdbId()) || 0);
    private readonly away = signal(0);
    protected readonly given = computed(() =>
        this.verdicts.get('movie', this.id())
    );
    protected readonly shown = computed(
        () =>
            this.id() > 0 &&
            this.verdicts.ready() &&
            !this.lock.forced() &&
            !this.playing() &&
            (this.started() ||
                this.watched() ||
                this.away() === this.id() ||
                !!this.given())
    );
    /** Watched state when the page opened: only an end seen here asks. */
    private seen?: { id: number; watched: boolean };

    constructor() {
        void this.verdicts.load();
        effect(() => {
            const id = this.id();
            const watched = this.watched();
            const playing = this.playing();
            if (this.seen?.id !== id) this.seen = { id, watched: true };
            // The stored state arrives after the page; playback starts later.
            if (playing) this.seen = { id, watched };
            else if (watched && !this.seen.watched) {
                this.seen = { id, watched };
                untracked(() => this.ask());
            }
        });
    }

    protected returned(event: Event): void {
        const awayMs = (event as CustomEvent<{ awayMs?: number }>).detail
            ?.awayMs;
        if (!awayMs || awayMs < FILM_AWAY_MS || !this.id()) return;
        this.away.set(this.id());
        this.ask();
    }

    protected answered(verdict: Verdict): void {
        const next = this.given() === verdict ? null : verdict;
        void this.verdicts.set('movie', this.id(), this.filmTitle(), next);
    }

    private ask(): void {
        if (this.given()) return;
        setTimeout(
            () =>
                this.host.nativeElement
                    .querySelector<HTMLButtonElement>('button')
                    ?.focus(),
            400
        );
    }
}
