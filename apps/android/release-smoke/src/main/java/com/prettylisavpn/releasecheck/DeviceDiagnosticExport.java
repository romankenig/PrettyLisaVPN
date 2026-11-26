package com.prettylisavpn.releasecheck;

import android.content.Context;
import android.os.Bundle;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Test;

/** Explicit operator test only, signed with the target key; never runs in normal CI. */
public class DeviceDiagnosticExport {
    @Test public void exportLocalSanitizedJournal() throws Exception {
        Context target = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File file = new File(target.getNoBackupFilesDir(), "support-diagnostics/events.jsonl");
        if (!file.isFile()) return;
        if (file.length() > 2 * 1024 * 1024 + 2048) throw new AssertionError("Journal exceeds limit");
        for (String line : Files.readAllLines(file.toPath(), StandardCharsets.UTF_8)) {
            Bundle event = new Bundle();
            event.putString("pl_diagnostic", line);
            InstrumentationRegistry.getInstrumentation().sendStatus(0, event);
        }
    }
}
