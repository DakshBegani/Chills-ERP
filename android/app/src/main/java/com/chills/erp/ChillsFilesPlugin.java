package com.chills.erp;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Lets the web app share, save and print files inside the Android app.
 * The Android WebView ignores window.print(), <a download> and navigator.share(files),
 * so the web code calls these methods instead when it runs inside the app.
 */
@CapacitorPlugin(name = "ChillsFiles")
public class ChillsFilesPlugin extends Plugin {

    /** Opens the Android share sheet (WhatsApp, Drive, Gmail...) with the file attached. */
    @PluginMethod
    public void share(PluginCall call) {
        try {
            File file = writeToCache(call);
            String mimeType = call.getString("mimeType", "application/pdf");
            String title = call.getString("title", "Share");
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mimeType);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, title);
            String text = call.getString("text");
            if (text != null) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(send, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not share the file: " + error.getMessage());
        }
    }

    /** Saves the file in the phone's Downloads folder and opens it. */
    @PluginMethod
    public void save(PluginCall call) {
        String fileName = safeName(call.getString("fileName", "invoice.pdf"));
        String mimeType = call.getString("mimeType", "application/pdf");
        try {
            byte[] bytes = decode(call);
            Uri openUri;
            JSObject result = new JSObject();

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("Downloads folder is not available");
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) throw new IllegalStateException("Could not open the file for writing");
                    out.write(bytes);
                }
                openUri = uri;
                result.put("location", "Downloads");
            } else {
                // Older Android: keep a copy in the app and open it; the viewer offers "Save" / "Share".
                File file = writeBytes(bytes, fileName);
                openUri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                result.put("location", "app");
            }

            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(openUri, mimeType);
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getActivity().startActivity(view);
            } catch (ActivityNotFoundException ignored) {
                // No PDF viewer installed: the file is still saved.
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not save the file: " + error.getMessage());
        }
    }

    /** Prints the current screen (the invoice / report) with Android's print dialog, which also offers "Save as PDF". */
    @PluginMethod
    public void print(PluginCall call) {
        String jobName = call.getString("jobName", "Chills ERP");
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager printManager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                WebView webView = getBridge().getWebView();
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
                printManager.print(jobName, adapter, new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                call.resolve();
            } catch (Exception error) {
                call.reject("Could not open printing: " + error.getMessage());
            }
        });
    }

    private byte[] decode(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) throw new IllegalArgumentException("No file data");
        int comma = data.indexOf(',');
        if (data.startsWith("data:") && comma > 0) data = data.substring(comma + 1);
        return Base64.decode(data, Base64.DEFAULT);
    }

    private File writeToCache(PluginCall call) throws Exception {
        return writeBytes(decode(call), safeName(call.getString("fileName", "invoice.pdf")));
    }

    private File writeBytes(byte[] bytes, String fileName) throws Exception {
        File dir = new File(getContext().getCacheDir(), "shared");
        if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("Could not create cache folder");
        File file = new File(dir, fileName);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
        }
        return file;
    }

    private String safeName(String name) {
        String cleaned = name.replaceAll("[^a-zA-Z0-9._-]", "-");
        return cleaned.isEmpty() ? "invoice.pdf" : cleaned;
    }
}
