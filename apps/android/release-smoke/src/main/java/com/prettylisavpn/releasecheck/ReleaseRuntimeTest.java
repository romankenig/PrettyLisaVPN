package com.prettylisavpn.releasecheck;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.gson.Gson;
import com.google.gson.JsonObject;
import org.junit.Test;

/** Runs against the actual R8 release DEX/native payload, without fixtures or network. */
public class ReleaseRuntimeTest {
    private final Context target = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private Class<?> model(String name) throws Exception {
        return Class.forName("com.prettylisavpn.android." + name, true, target.getClassLoader());
    }

    @Test public void productionIdentityAndPersistedModelsSurviveR8() throws Exception {
        assertEquals("com.prettylisavpn.android", target.getPackageName());
        assertEquals(0, target.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE);
        Gson gson = new Gson();
        String credentials = "{\"sessionId\":\"test-session\",\"refreshToken\":\"not-a-real-token\",\"expiresAt\":\"2030-01-01T00:00:00Z\",\"rotationPending\":true,\"rotationId\":\"test-rotation\"}";
        Object stored = gson.fromJson(credentials, model("auth.Credentials"));
        assertEquals(gson.fromJson(credentials, JsonObject.class), gson.toJsonTree(stored));
        String selection = "{\"mode\":\"exclude\",\"include\":{\"services\":[],\"masks\":[]},\"exclude\":{\"services\":[],\"masks\":[\"example.com\"]},\"preset_defaults\":false,\"automatic_route\":true}";
        Object policy = gson.fromJson(selection, model("vpn.TrafficSelection"));
        assertEquals(gson.fromJson(selection, JsonObject.class), gson.toJsonTree(policy));
        Object service = gson.fromJson("{\"id\":\"test\",\"slug\":\"test\",\"name\":\"Test\",\"icon\":\"test\",\"domains\":[\"example.com\"]}", model("vpn.TrafficService"));
        assertEquals("test", gson.toJsonTree(service).getAsJsonObject().get("slug").getAsString());
    }

    @Test public void managedJniLoadsCreatesAndStopsRealEngine() throws Exception {
        Class<?> mobile = Class.forName("com.prettylisavpn.enginecore.mobile.Mobile", true, target.getClassLoader());
        assertEquals("0.9.2", mobile.getMethod("version").invoke(null));
        Object engine = mobile.getMethod("newEngine").invoke(null);
        assertEquals(false, engine.getClass().getMethod("running").invoke(engine));
        engine.getClass().getMethod("stop").invoke(engine);
        assertEquals(false, engine.getClass().getMethod("running").invoke(engine));
        // Load the actual WireGuard shared object, not a mocked backend.
        System.load(target.getApplicationInfo().nativeLibraryDir + "/libwg-go.so");
    }

    @Test public void routingProtocolSurvivesR8ForEveryTrafficMode() throws Exception {
        Gson gson = new Gson();
        Class<?> routing = model("vpn.RoutingPolicy");
        for (String mode : new String[]{"all", "include", "exclude"}) {
            for (boolean automatic : new boolean[]{false, true}) {
                Object policy = routing.getConstructor(String.class, java.util.List.class,
                    java.util.List.class, boolean.class).newInstance(mode,
                    java.util.Collections.singletonList("example.com"),
                    java.util.Collections.singletonList("8.8.8.0/24"), automatic);
                JsonObject json = gson.toJsonTree(policy).getAsJsonObject();
                assertEquals(4, json.size());
                assertEquals(mode, json.get("mode").getAsString());
                assertEquals("example.com", json.getAsJsonArray("domains").get(0).getAsString());
                assertEquals("8.8.8.0/24", json.getAsJsonArray("ipv4_cidrs").get(0).getAsString());
                assertEquals(automatic, json.get("automatic_route").getAsBoolean());
            }
        }
    }
}
