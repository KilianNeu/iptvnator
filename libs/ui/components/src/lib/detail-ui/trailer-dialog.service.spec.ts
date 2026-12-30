import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { TrailerDialogState } from './trailer-dialog-state';
import { TrailerDialogService } from './trailer-dialog.service';

describe('TrailerDialogService', () => {
    it('reports the modal as open until it closed', () => {
        const closed = new Subject<void>();
        const open = vi.fn().mockReturnValue({ afterClosed: () => closed });
        TestBed.configureTestingModule({
            providers: [{ provide: MatDialog, useValue: { open } }],
        });
        const state = TestBed.inject(TrailerDialogState);

        TestBed.inject(TrailerDialogService).open({
            embedUrl: 'https://www.youtube-nocookie.com/embed/abc',
            title: 'Black Harbor',
        });
        expect(open).toHaveBeenCalledTimes(1);
        expect(state.dialogOpen()).toBe(true);

        closed.next();
        expect(state.dialogOpen()).toBe(false);
    });

    it('leaves the trailer to the YouTube app where the shell has one', () => {
        const open = vi.fn();
        TestBed.configureTestingModule({
            providers: [{ provide: MatDialog, useValue: { open } }],
        });
        const openYoutube = vi.fn().mockReturnValue(true);
        Reflect.set(window, '__tvShell', { openYoutube });
        try {
            const ref = TestBed.inject(TrailerDialogService).open({
                embedUrl: 'https://www.youtube-nocookie.com/embed/abc12345678',
                title: 'Black Harbor',
            });
            expect(ref).toBeNull();
            expect(openYoutube).toHaveBeenCalledWith('abc12345678');
            expect(open).not.toHaveBeenCalled();
        } finally {
            Reflect.deleteProperty(window, '__tvShell');
        }
    });
});
