import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { SettingsStore } from '@iptvnator/services';
import {
    MdblistRatingsService,
    type MdblistStatus,
    onlyGermanAndEnglish,
    setOnlyGermanAndEnglish,
} from '@iptvnator/shared/tmdb-runtime';
import {
    FieldComponent,
    FieldControlDirective,
} from '@iptvnator/ui/components/form-field';

type CardState = 'idle' | 'checking' | 'off' | 'storage' | MdblistStatus;

/** Only the TV shell of this fork shows the card, so its wording is not in the locale files. */
const TEXT = {
    en: {
        title: 'Ratings (MDBList)',
        about: 'Shows IMDb, Rotten Tomatoes, Metacritic and Letterboxd on movie and series pages. When you open a title, its TMDB number is sent to mdblist.com. You find a free key there under Preferences, API Access.',
        label: 'MDBList API key',
        save: 'Save and check',
        idle: '',
        checking: 'Checking…',
        ok: 'Key works and is saved.',
        off: 'Key removed. Ratings are off.',
        key: 'Saved, but MDBList rejects this key.',
        limit: 'Saved. The daily limit of this key is used up.',
        error: 'Saved, but MDBList cannot be reached right now.',
        storage: 'The key could not be saved on this device.',
        language: 'German and English groups only',
        languageAbout:
            'Keeps only those movie, series and channel groups. Groups without a language stay. Restart the app after a change.',
    },
    de: {
        title: 'Bewertungen (MDBList)',
        about: 'Zeigt IMDb, Rotten Tomatoes, Metacritic und Letterboxd auf Film- und Serienseiten. Beim Öffnen eines Titels geht seine TMDB-Nummer an mdblist.com. Einen kostenlosen Schlüssel findest du dort unter Preferences, API Access.',
        label: 'MDBList-API-Schlüssel',
        save: 'Speichern und prüfen',
        idle: '',
        checking: 'Wird geprüft…',
        ok: 'Schlüssel funktioniert und ist gespeichert.',
        off: 'Schlüssel entfernt. Bewertungen sind aus.',
        key: 'Gespeichert, aber MDBList lehnt diesen Schlüssel ab.',
        limit: 'Gespeichert. Das Tageslimit des Schlüssels ist aufgebraucht.',
        error: 'Gespeichert, aber MDBList ist gerade nicht erreichbar.',
        storage:
            'Der Schlüssel konnte auf diesem Gerät nicht gespeichert werden.',
        language: 'Nur deutsche und englische Gruppen',
        languageAbout:
            'Behält nur diese Film-, Serien- und Sendergruppen. Gruppen ohne Sprachangabe bleiben dabei. Nach einer Änderung die App neu starten.',
    },
} satisfies Record<string, Record<CardState | string, string>>;

@Component({
    selector: 'app-settings-mdblist-card',
    imports: [
        FieldComponent,
        FieldControlDirective,
        MatButtonModule,
        MatCheckboxModule,
    ],
    template: `
        <section class="settings-section">
            <div class="settings-card">
                <div class="setting-item" data-setting-id="mdblist-key">
                    <div class="setting-item__meta">
                        <div class="setting-item__title">
                            {{ text().title }}
                        </div>
                        <p>{{ text().about }}</p>
                    </div>
                    <div
                        class="setting-item__control setting-item__control--stack"
                    >
                        <app-field
                            labelHidden
                            class="settings-text-field"
                            [label]="text().label"
                        >
                            <input
                                #key
                                appFieldControl
                                type="password"
                                autocomplete="off"
                                [value]="mdblist.apiKey()"
                                data-test-id="mdblist-api-key"
                            />
                        </app-field>
                        <div class="tmdb-key-test">
                            <button
                                mat-flat-button
                                type="button"
                                [disabled]="state() === 'checking'"
                                (click)="save(key.value)"
                                data-test-id="mdblist-save"
                            >
                                {{ text().save }}
                            </button>
                            <span role="status" data-test-id="mdblist-status">{{
                                text()[state()]
                            }}</span>
                        </div>
                    </div>
                </div>
                <div class="setting-item" data-setting-id="catalog-language">
                    <div class="setting-item__meta">
                        <mat-checkbox
                            [checked]="onlyGermanAndEnglish()"
                            (change)="setLanguageFilter($event.checked)"
                            data-test-id="catalog-language"
                        >
                            {{ text().language }}
                        </mat-checkbox>
                        <p>{{ text().languageAbout }}</p>
                    </div>
                </div>
            </div>
        </section>
    `,
    styles: ':host { display: contents; }',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsMdblistCardComponent {
    protected readonly mdblist = inject(MdblistRatingsService);
    private readonly settings = inject(SettingsStore);
    protected readonly state = signal<CardState>('idle');
    protected readonly text = computed(() =>
        this.settings.language() === 'de' ? TEXT.de : TEXT.en
    );

    protected readonly onlyGermanAndEnglish = onlyGermanAndEnglish;

    /** The catalog is filtered while it loads, so it has to load again. */
    protected setLanguageFilter(on: boolean): void {
        setOnlyGermanAndEnglish(on);
        location.reload();
    }

    protected async save(value: string): Promise<void> {
        if (!this.mdblist.saveApiKey(value)) {
            this.state.set('storage');
        } else if (!value.trim()) {
            this.state.set('off');
        } else {
            this.state.set('checking');
            this.state.set(await this.mdblist.checkApiKey(value));
        }
    }
}
