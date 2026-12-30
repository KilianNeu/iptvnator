import { AppConfig } from '../../environments/environment';
import { sourceConnection } from '@iptvnator/services/source-sync/connection';
import { isAndroidShellRuntime } from '@iptvnator/workspace/runtime/data-access';

export interface IptvnatorRuntimeConfig {
    readonly BACKEND_URL?: string;
}

export function resolveBackendUrl(
    runtimeConfig: IptvnatorRuntimeConfig | undefined,
    fallbackUrl: string
): string {
    const runtimeUrl = runtimeConfig?.BACKEND_URL?.trim();
    return runtimeUrl || fallbackUrl;
}

export function getRuntimeBackendUrl(): string {
    const connection = sourceConnection();
    if (
        connection &&
        !globalThis.window?.electron &&
        !usesEmbeddedShellBackend()
    )
        return connection.apiUrl;
    return resolveBackendUrl(
        globalThis.window?.__IPTVNATOR_CONFIG__,
        AppConfig.BACKEND_URL
    );
}

/**
 * The TV shell's own page, served beside its embedded backend. A connected
 * server only synchronizes there: the backend on the device trims catalogs
 * to what it can hold and keeps provider requests off the server.
 */
export function usesEmbeddedShellBackend(): boolean {
    return (
        isAndroidShellRuntime() &&
        !('HostedAccessApi' in window) &&
        window.location.hostname === '127.0.0.1' &&
        window.__IPTVNATOR_CONFIG__?.BACKEND_URL?.trim() === '/api'
    );
}

export interface ServiceWorkerRuntimeContext {
    readonly electronBridge?: unknown;
    readonly protocol?: string;
    readonly tvShell?: boolean;
}

function getDefaultServiceWorkerRuntimeContext(): ServiceWorkerRuntimeContext {
    const browserWindow = globalThis.window as
        (Window & { electron?: unknown }) | undefined;

    return {
        electronBridge: browserWindow?.electron,
        protocol:
            browserWindow?.location?.protocol ?? globalThis.location?.protocol,
        tvShell: isAndroidShellRuntime(),
    };
}

export function shouldEnableServiceWorker(
    production = AppConfig.production,
    navigatorRef: Navigator | undefined = globalThis.navigator,
    runtimeContext = getDefaultServiceWorkerRuntimeContext()
): boolean {
    return (
        production &&
        !!navigatorRef &&
        'serviceWorker' in navigatorRef &&
        !runtimeContext.electronBridge &&
        !runtimeContext.tvShell &&
        runtimeContext.protocol !== 'file:'
    );
}
