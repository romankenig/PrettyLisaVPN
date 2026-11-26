package com.prettylisavpn.android.auth

import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class DemoMigrationTest {
    private val current = "a".repeat(64)
    private val previous = "b".repeat(64)
    private val tokens = Tokens("newly-issued-test-token", 900,
        Credentials("30000000-0000-0000-0000-000000000002", "test-refresh", "2030-01-01T00:00:00Z"))

    @Test fun bridgeRequiresExactPackageAndPrivateSigner() {
        assertTrue(permittedDemoBridgeCaller(RELEASE_PACKAGE, RELEASE_CERTIFICATE))
        assertFalse(permittedDemoBridgeCaller(RELEASE_PACKAGE, LEGACY_CERTIFICATE))
        assertFalse(permittedDemoBridgeCaller(LEGACY_PACKAGE, RELEASE_CERTIFICATE))
        assertFalse(permittedDemoBridgeCaller("unknown", RELEASE_CERTIFICATE))
    }

    private fun api(vault: MemoryVault, calls: MutableList<String>, failure: String? = null) = object : AuthApi {
        override suspend fun demo(deviceKey: String): Tokens { calls += "login:$deviceKey"; return tokens }
        override suspend fun migrateDemo(access: String, deviceKey: String) {
            assertEquals(tokens.access, access); assertNull(vault.value)
            calls += "migrate:$deviceKey"
            failure?.let { throw AuthFailure(it) }
        }
        override suspend fun me(access: String): Profile {
            assertEquals(tokens.credentials, vault.value)
            return Profile("", "Demo", 1, "original-principal")
        }
        override suspend fun requestOtp(email: String) = error("Unexpected OTP")
        override suspend fun verifyOtp(email: String, code: String, installationId: String, deviceName: String): Tokens = error("Unexpected OTP")
        override suspend fun refresh(credentials: Credentials) = tokens
        override suspend fun logout(access: String) = Unit
    }

    @Test fun bindsBeforePersistingAndReinstallationUsesCurrentIdentity() = runBlocking {
        val vault = MemoryVault(); val calls = mutableListOf<String>(); val api = api(vault, calls)
        val session = SessionCoordinator(api, vault, "test", demoIdentity = { current }, legacyDemoIdentity = { previous })
        assertEquals("original-principal", session.demo().id)
        assertEquals(listOf("login:$previous", "migrate:$current"), calls)
        session.logout(); calls.clear()
        assertEquals("original-principal", SessionCoordinator(api, vault, "test", demoIdentity = { current }).demo().id)
        assertEquals(listOf("login:$current"), calls)
    }

    @Test fun conflictsAndNetworkFailureNeverFallBackToFreshAllowance() = runBlocking {
        for (failure in listOf("DEMO_MIGRATION_CONFLICT", "DEMO_UNAVAILABLE", "network_uncertain")) {
            val vault = MemoryVault(); val calls = mutableListOf<String>()
            val session = SessionCoordinator(api(vault, calls, failure), vault, "test", demoIdentity = { current }, legacyDemoIdentity = { previous })
            try { session.demo(); fail("Migration unexpectedly succeeded") }
            catch (error: AuthFailure) { assertEquals(failure, error.code) }
            assertNull(vault.value); assertNull(session.profile)
            assertEquals(listOf("login:$previous", "migrate:$current"), calls)
        }
    }

    @Test fun oldInstallationWithoutBridgeStopsBeforeNetwork() = runBlocking {
        val vault = MemoryVault(); val calls = mutableListOf<String>()
        val session = SessionCoordinator(api(vault, calls), vault, "test", demoIdentity = { current },
            legacyDemoIdentity = { throw AuthFailure("DEMO_LEGACY_UPDATE_REQUIRED") })
        try { session.demo(); fail("Missing bridge accepted") }
        catch (error: AuthFailure) { assertEquals("DEMO_LEGACY_UPDATE_REQUIRED", error.code) }
        assertTrue(calls.isEmpty()); assertNull(vault.value)
    }
}
