package com.prettylisavpn.android

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.VpnService
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.prettylisavpn.android.vpn.ManagedRuntime
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketException

/** Isolated emulator only: real packaged TUN, reserved endpoint, no account/API. */
class ManagedAddressFamilyTest {
    @Test fun unsupportedIPv6FailsBeforeHandshake() = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        assertNull("Emulator script must grant VPN consent", VpnService.prepare(context))
        val connectivity = context.getSystemService(ConnectivityManager::class.java)
        ActivityScenario.launch(MainActivity::class.java).use {
            val mode = "include"
            val runtime = ManagedRuntime(context) { }
            try {
                // RFC 5737 server: only local rejection is asserted, never
                // remote VPN connectivity or a user's account/credentials.
                runtime.start("""{"version":1,"session":"11111111-1111-4111-8111-111111111111",
                    "country":"DE","method":"VLESS_TLS","server":"192.0.2.20","port":443,
                    "secret":"11111111-1111-4111-8111-111111111111","server_name":"vpn.example.com",
                    "routing":{"mode":"$mode","domains":[],"automatic_route":false}}""".trimIndent())
                val deadline = SystemClock.elapsedRealtime() + 10_000
                var vpn = connectivity.allNetworks.firstOrNull { network ->
                    connectivity.getNetworkCapabilities(network)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
                }
                while (vpn == null && SystemClock.elapsedRealtime() < deadline) {
                    SystemClock.sleep(100)
                    vpn = connectivity.allNetworks.firstOrNull { network ->
                        connectivity.getNetworkCapabilities(network)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
                    }
                }
                val link = requireNotNull(connectivity.getLinkProperties(requireNotNull(vpn)))
                assertTrue("TUN must expose only usable IPv4 addresses", link.linkAddresses.isNotEmpty() &&
                    link.linkAddresses.all { address -> address.address is Inet4Address })
                while (connectivity.activeNetwork != vpn && SystemClock.elapsedRealtime() < deadline) {
                    SystemClock.sleep(100)
                }
                assertEquals("Ordinary app sockets must use the VPN", vpn, connectivity.activeNetwork)
                // ConnectivityManager can expose the VPN before its UID routes
                // reach the kernel, particularly on API 26. An IPv4 SYN to an
                // unallocated FakeDNS address can be acknowledged only by our
                // TUN stack; the unknown-address route then closes it locally.
                // This is a readiness probe, not remote VPN acceptance.
                val routeDeadline = SystemClock.elapsedRealtime() + 10_000
                var ipv4Ready = false
                while (!ipv4Ready && SystemClock.elapsedRealtime() < routeDeadline) {
                    try {
                        Socket().use { socket ->
                            socket.connect(InetSocketAddress("198.18.255.254", 443), 500)
                        }
                        ipv4Ready = true
                    } catch (_: IOException) { SystemClock.sleep(100) }
                }
                assertTrue("IPv4 TUN route must be installed before probing IPv6", ipv4Ready)
                // A literal AAAA result also covers Private DNS/browser DoH,
                // which bypass the engine's FakeDNS answer filter.
                // Do not explicitly bind to a VPN Network: Android restricts
                // that operation. Exercise the default app route, like a browser.
                Socket().use { socket ->
                    val started = SystemClock.elapsedRealtime()
                    try {
                        socket.connect(InetSocketAddress(InetAddress.getByName("2001:db8::2"), 443), 3_000)
                        fail("Unsupported IPv6 completed its TCP handshake in $mode")
                    } catch (_: SocketException) {
                        assertTrue("IPv6 must fail locally, not time out", SystemClock.elapsedRealtime() - started < 2_000)
                    }
                }
            } finally {
                runtime.stop()
            }
        }
    }
}
