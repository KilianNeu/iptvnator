import { inject, Injectable } from '@angular/core';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { TrailerDialogState } from './trailer-dialog-state';
import {
    TrailerDialogComponent,
    type TrailerDialogData,
} from './trailer-dialog.component';

const TRAILER_DIALOG_PANEL_CLASS = 'app-trailer-dialog-panel';

/** Opens the trailer modal at one width for every details page. */
@Injectable({ providedIn: 'root' })
export class TrailerDialogService {
    private readonly dialog = inject(MatDialog);
    private readonly state = inject(TrailerDialogState);

    /** Null when the TV shell showed the trailer in the YouTube app instead. */
    open(data: TrailerDialogData): MatDialogRef<TrailerDialogComponent> | null {
        if (openInYoutubeApp(data.embedUrl)) return null;
        const ref = this.dialog.open(TrailerDialogComponent, {
            data,
            width: 'min(880px, calc(100vw - 48px))',
            maxWidth: '880px',
            autoFocus: 'dialog',
            panelClass: TRAILER_DIALOG_PANEL_CLASS,
        });
        this.state.opened();
        ref.afterClosed().subscribe(() => this.state.closed());
        return ref;
    }
}

function openInYoutubeApp(embedUrl: string): boolean {
    const shell = (
        window as Window & {
            __tvShell?: { openYoutube?(videoId: string): boolean };
        }
    ).__tvShell;
    const videoId = /\/embed\/([\w-]{6,20})/.exec(embedUrl)?.[1];
    return !!videoId && shell?.openYoutube?.(videoId) === true;
}
