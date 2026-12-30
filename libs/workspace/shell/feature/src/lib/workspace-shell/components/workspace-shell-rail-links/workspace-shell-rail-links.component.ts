import {
    ChangeDetectionStrategy,
    Component,
    inject,
    input,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import {
    IsActiveMatchOptions,
    Router,
    RouterLink,
    RouterLinkActive,
} from '@angular/router';
import {
    PortalRailLink,
    PortalRailSection,
} from '@iptvnator/portal/shared/util';
import { TranslateService } from '@ngx-translate/core';

/** One-word names for looks that write the menu out (apps/web/src/_looks.scss). */
const SHORT_LABEL_KEYS: Readonly<Record<string, string>> = {
    sources: 'WORKSPACE.SHELL.RAIL_SOURCES',
    'global-favorites': 'WORKSPACE.SHELL.RAIL_GLOBAL_FAVORITES',
    'global-recent': 'WORKSPACE.SHELL.RAIL_GLOBAL_RECENT',
    vod: 'WORKSPACE.SHELL.RAIL_MOVIES',
    series: 'WORKSPACE.SHELL.RAIL_SERIES',
    live: 'WORKSPACE.SHELL.RAIL_LIVE',
    itv: 'WORKSPACE.SHELL.RAIL_LIVE',
    radio: 'WORKSPACE.SHELL.RAIL_RADIO',
    'recently-added': 'WORKSPACE.SHELL.RAIL_RECENTLY_ADDED',
    search: 'WORKSPACE.SHELL.RAIL_SEARCH',
    downloads: 'WORKSPACE.SHELL.RAIL_DOWNLOADS',
};

@Component({
    selector: 'app-workspace-shell-rail-links',
    imports: [MatIcon, MatTooltip, RouterLink, RouterLinkActive],
    templateUrl: './workspace-shell-rail-links.component.html',
    styleUrl: './workspace-shell-rail-links.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceShellRailLinksComponent {
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);

    readonly links = input<PortalRailLink[]>([]);
    /** Translated name; the rail shows several link groups side by side. */
    readonly label = input.required<string>();
    readonly selectedSection = input<
        PortalRailSection | string | null | undefined
    >(null);
    readonly activeClass = input<'active' | 'is-active'>('is-active');

    resolveIcon(link: PortalRailLink): string {
        const normalizedPath = link.path
            .map((segment) => String(segment))
            .join('/');
        if (normalizedPath.includes('/workspace/sources')) {
            return 'playlist_play';
        }

        return link.icon;
    }

    shortLabel(link: PortalRailLink): string {
        const page = link.path.join('/').split('/').pop() ?? '';
        if (page === 'dashboard') return 'Start';
        const key = SHORT_LABEL_KEYS[page];
        return key ? this.translate.instant(key) : link.tooltip;
    }

    isActive(link: PortalRailLink): boolean {
        const selectedSection = this.selectedSection();
        if (selectedSection && link.section) {
            return selectedSection === link.section;
        }

        const commands = link.path.map((segment) => String(segment));
        const tree = this.router.createUrlTree(commands);
        const matchOptions: IsActiveMatchOptions = {
            paths: link.exact ? 'exact' : 'subset',
            queryParams: 'ignored',
            fragment: 'ignored',
            matrixParams: 'ignored',
        };
        return this.router.isActive(tree, matchOptions);
    }
}
