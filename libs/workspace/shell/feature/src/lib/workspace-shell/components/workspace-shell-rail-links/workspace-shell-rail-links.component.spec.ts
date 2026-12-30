import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { WorkspaceShellRailLinksComponent } from './workspace-shell-rail-links.component';

describe('WorkspaceShellRailLinksComponent', () => {
    function render(selectedSection: string | null) {
        TestBed.configureTestingModule({
            imports: [WorkspaceShellRailLinksComponent],
            providers: [provideRouter([]), provideTranslateService()],
        });
        const fixture = TestBed.createComponent(
            WorkspaceShellRailLinksComponent
        );
        fixture.componentRef.setInput('label', 'Source sections');
        fixture.componentRef.setInput('selectedSection', selectedSection);
        fixture.componentRef.setInput('links', [
            {
                icon: 'live_tv',
                tooltip: 'Live TV',
                path: ['/workspace', 'xtreams', 'p1', 'live'],
                section: 'live',
            },
            {
                icon: 'movie',
                tooltip: 'Movies',
                path: ['/workspace', 'xtreams', 'p1', 'vod'],
                section: 'vod',
            },
        ]);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('names its navigation landmark with the given label', () => {
        const nav = render(null).querySelector('nav');

        expect(nav?.getAttribute('aria-label')).toBe('Source sections');
    });

    it('gives every link a short name for looks that write the menu out', () => {
        const links = render(null).querySelectorAll('a');

        expect(
            Array.from(links, (link) => link.getAttribute('data-label'))
        ).toEqual(['WORKSPACE.SHELL.RAIL_LIVE', 'WORKSPACE.SHELL.RAIL_MOVIES']);
    });

    it('marks the selected section as the current page', () => {
        const current = render('vod').querySelectorAll('[aria-current="page"]');

        expect(
            Array.from(current, (link) => link.getAttribute('aria-label'))
        ).toEqual(['Movies']);
    });
});
