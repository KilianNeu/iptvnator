package org.tvshell.iptvnator.ui;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;

/** Trailers open in the YouTube app of the device: Fire TV, Android TV or phone. */
final class YoutubeApp {
    private static final String[] PACKAGES = {
        "com.amazon.firetv.youtube", "com.google.android.youtube.tv", "com.google.android.youtube"
    };

    private YoutubeApp() {}

    static boolean installed(PackageManager packages) { return packageName(packages) != null; }

    private static String packageName(PackageManager packages) {
        for (String name : PACKAGES) {
            try {
                if (packages.getApplicationInfo(name, 0).enabled) return name;
            } catch (PackageManager.NameNotFoundException absent) {
                // Try the next edition.
            }
        }
        return null;
    }

    static boolean open(Activity activity, String videoId) {
        if (videoId == null || !videoId.matches("[\\w-]{6,20}")) return false;
        PackageManager packages = activity.getPackageManager();
        String name = packageName(packages);
        if (name == null) return false;
        Uri video = Uri.parse("https://www.youtube.com/watch?v=" + videoId);
        Intent view = new Intent(Intent.ACTION_VIEW, video).setPackage(name);
        if (view.resolveActivity(packages) == null) {
            // The Fire TV edition declares no link filter on every version, but reads the link.
            Intent launch = packages.getLeanbackLaunchIntentForPackage(name);
            if (launch == null) launch = packages.getLaunchIntentForPackage(name);
            if (launch == null || launch.getComponent() == null) return false;
            view = new Intent(Intent.ACTION_VIEW, video).setComponent(launch.getComponent());
        }
        try {
            activity.startActivity(view);
            return true;
        } catch (ActivityNotFoundException | SecurityException refused) {
            return false;
        }
    }
}
