package com.aledara.teachermanager;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeExternalLauncher")
public class NativeExternalLauncherPlugin extends Plugin {
    private static final String WHATSAPP_PACKAGE = "com.whatsapp";
    private static final String WHATSAPP_BUSINESS_PACKAGE = "com.whatsapp.w4b";

    private boolean isPackageInstalled(String packageName) {
        try {
            PackageManager pm = getContext().getPackageManager();
            pm.getPackageInfo(packageName, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean tryLaunchIntent(Uri uri, String packageName) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (packageName != null && !packageName.isEmpty()) {
                intent.setPackage(packageName);
            }
            getContext().startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void isWhatsAppInstalled(PluginCall call) {
        boolean standard = isPackageInstalled(WHATSAPP_PACKAGE);
        boolean business = isPackageInstalled(WHATSAPP_BUSINESS_PACKAGE);
        JSObject result = new JSObject();
        result.put("installed", standard || business);
        result.put("standard", standard);
        result.put("business", business);
        call.resolve(result);
    }

    @PluginMethod
    public void openWhatsApp(PluginCall call) {
        String phone = call.getString("phone", "");
        String text = call.getString("text", "");
        String groupUrl = call.getString("groupUrl", "");

        JSObject result = new JSObject();

        // 1. Group invite link handling (e.g. https://chat.whatsapp.com/...)
        if (groupUrl != null && !groupUrl.trim().isEmpty()) {
            String trimmedUrl = groupUrl.trim();
            if (!trimmedUrl.startsWith("https://") && !trimmedUrl.startsWith("http://") && !trimmedUrl.startsWith("whatsapp://")) {
                result.put("launched", false);
                result.put("reason", "invalid_url");
                call.resolve(result);
                return;
            }
            Uri uri = Uri.parse(trimmedUrl);
            if (isPackageInstalled(WHATSAPP_PACKAGE) && tryLaunchIntent(uri, WHATSAPP_PACKAGE)) {
                result.put("launched", true);
                result.put("app", "whatsapp");
                call.resolve(result);
                return;
            }
            if (isPackageInstalled(WHATSAPP_BUSINESS_PACKAGE) && tryLaunchIntent(uri, WHATSAPP_BUSINESS_PACKAGE)) {
                result.put("launched", true);
                result.put("app", "whatsapp_business");
                call.resolve(result);
                return;
            }
            if (tryLaunchIntent(uri, null)) {
                result.put("launched", true);
                result.put("app", "browser");
                call.resolve(result);
                return;
            }
            result.put("launched", false);
            result.put("reason", "whatsapp_not_installed");
            call.resolve(result);
            return;
        }

        // 2. Direct phone or text-picker WhatsApp deep link
        Uri.Builder builder = new Uri.Builder()
                .scheme("whatsapp")
                .authority("send");
        if (phone != null && !phone.trim().isEmpty()) {
            builder.appendQueryParameter("phone", phone.trim());
        }
        if (text != null && !text.isEmpty()) {
            builder.appendQueryParameter("text", text);
        }
        Uri waUri = builder.build();

        if (isPackageInstalled(WHATSAPP_PACKAGE) && tryLaunchIntent(waUri, WHATSAPP_PACKAGE)) {
            result.put("launched", true);
            result.put("app", "whatsapp");
            call.resolve(result);
            return;
        }
        if (isPackageInstalled(WHATSAPP_BUSINESS_PACKAGE) && tryLaunchIntent(waUri, WHATSAPP_BUSINESS_PACKAGE)) {
            result.put("launched", true);
            result.put("app", "whatsapp_business");
            call.resolve(result);
            return;
        }

        result.put("launched", false);
        result.put("reason", "whatsapp_not_installed");
        call.resolve(result);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        JSObject result = new JSObject();
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            result.put("launched", false);
            result.put("reason", "invalid_url");
            call.resolve(result);
            return;
        }
        String trimmed = rawUrl.trim();
        if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://") && !trimmed.startsWith("tel:")) {
            result.put("launched", false);
            result.put("reason", "unsupported_scheme");
            call.resolve(result);
            return;
        }
        boolean launched = tryLaunchIntent(Uri.parse(trimmed), null);
        result.put("launched", launched);
        if (!launched) {
            result.put("reason", "no_handler");
        }
        call.resolve(result);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        JSObject result = new JSObject();
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            Uri uri = Uri.fromParts("package", getContext().getPackageName(), null);
            intent.setData(uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            result.put("launched", true);
        } catch (Exception e) {
            result.put("launched", false);
        }
        call.resolve(result);
    }
}
