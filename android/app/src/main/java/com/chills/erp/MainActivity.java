package com.chills.erp;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Native share / save / print for invoices and reports (see ChillsFilesPlugin).
        registerPlugin(ChillsFilesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
