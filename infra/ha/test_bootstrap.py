"""Check private listener, authentication and pre-production fencing contracts."""

import unittest
from pathlib import Path

import yaml
from jinja2 import Environment, FileSystemLoader, StrictUndefined

ROOT = Path(__file__).parent


class BootstrapTests(unittest.TestCase):
    def setUp(self) -> None:
        self.environment = Environment(
            loader=FileSystemLoader(ROOT / "templates"), undefined=StrictUndefined
        )
        self.values = {
            "inventory_hostname": "ha-primary",
            "ha_ip": "10.77.29.1",
            "ha_patroni_image": "sha256:" + "a" * 64,
            **{
                name: str(index) * 64
                for index, name in enumerate(
                    [
                        "postgres_admin_password",
                        "postgres_replication_password",
                        "postgres_rewind_password",
                        "patroni_api_password",
                        "valkey_app_password",
                        "valkey_admin_password",
                        "valkey_replication_password",
                    ],
                    1,
                )
            },
        }

    def test_postgres_fencing_and_private_authentication(self) -> None:
        config = yaml.safe_load(self.environment.get_template("patroni.yml.j2").render(self.values))
        self.assertEqual(config["watchdog"]["mode"], "required")
        self.assertEqual(config["watchdog"]["safety_margin"], -1)
        self.assertEqual(config["postgresql"]["listen"], "127.0.0.1,10.77.29.1:5432")
        self.assertEqual(config["restapi"]["listen"], "10.77.29.1:8008")
        self.assertIn("authentication", config["restapi"])
        authority = config["etcd3"]
        self.assertEqual(authority["protocol"], "https")
        self.assertTrue(all(authority[key] for key in ["cacert", "cert", "key"]))
        dcs = config["bootstrap"]["dcs"]
        self.assertTrue(dcs["synchronous_mode"])
        self.assertTrue(dcs["check_timeline"])
        self.assertLessEqual(dcs["loop_wait"] + 2 * dcs["retry_timeout"], dcs["ttl"])
        self.assertFalse(config["postgresql"]["remove_data_directory_on_rewind_failure"])
        for rule in config["postgresql"]["pg_hba"]:
            self.assertNotIn("trust", rule)
            self.assertNotIn("0.0.0.0/0", rule)
        self.assertIn(
            "host replication replicator 127.0.0.1/32 scram-sha-256",
            config["postgresql"]["pg_hba"],
        )

    def test_replica_uses_its_own_identity(self) -> None:
        config = yaml.safe_load(
            self.environment.get_template("patroni.yml.j2").render(
                {**self.values, "inventory_hostname": "ha-replica", "ha_ip": "10.77.29.2"}
            )
        )
        self.assertEqual(config["name"], "ha-replica")
        self.assertEqual(config["postgresql"]["connect_address"], "10.77.29.2:5432")

    def test_valkey_cannot_resurrect_an_old_writer_on_restart(self) -> None:
        lines = self.environment.get_template("valkey.conf.j2").render(self.values).splitlines()
        self.assertIn("replicaof 127.0.0.1 1", lines)
        self.assertIn("replica-read-only yes", lines)
        self.assertIn("replica-serve-stale-data no", lines)
        self.assertIn("bind 127.0.0.1 10.77.29.1", lines)
        default_acl = next(line for line in lines if line.startswith("user default "))
        self.assertIn("-@admin -@dangerous", default_acl)
        self.assertNotIn("nopass", default_acl)

    def test_only_database_container_gets_watchdog_access(self) -> None:
        services = yaml.safe_load(
            self.environment.get_template("data-compose.yaml.j2").render(self.values)
        )["services"]
        self.assertEqual(set(services), {"postgres", "valkey"})
        self.assertEqual(services["postgres"]["group_add"], ["20001"])
        self.assertEqual(services["postgres"]["devices"], ["/dev/watchdog:/dev/watchdog:rw"])
        self.assertNotIn("devices", services["valkey"])
        for service in services.values():
            self.assertNotIn("ports", service)
            self.assertNotIn("privileged", service)
            self.assertEqual(service["cap_drop"], ["ALL"])
            self.assertIn("sha256:", service["image"])

    def test_bootstrap_refuses_production_instead_of_recreating_a_live_quorum(self) -> None:
        for filename in ["authority.yml", "data.yml"]:
            playbook = yaml.safe_load((ROOT / filename).read_text(encoding="utf-8"))
            tasks = playbook[0]["tasks"]
            assertions = [
                task["ansible.builtin.assert"]["that"]
                for task in tasks
                if "ansible.builtin.assert" in task
            ]
            self.assertIn("ha_phase == 'rehearsal'", assertions[0])
            self.assertTrue(any("PRODUCTION_DATA" in str(task) for task in tasks))
            self.assertTrue(
                any(
                    "not ha_" in str(value) and ".stat.exists" in str(value) for value in assertions
                )
            )

    def test_candidate_application_cannot_send_live_mail_or_payments(self) -> None:
        values = {**self.values, "postgres_app_password": "b" * 64}
        environment = self.environment.get_template("rehearsal-app.env.j2").render(values)
        self.assertIn("ENVIRONMENT=test", environment)
        self.assertIn("BILLING_PROVIDER=disabled", environment)
        self.assertIn("EMAIL_SMTP_HOST=127.0.0.1", environment)
        self.assertIn("/ha_rehearsal_app", environment)
        self.assertNotIn("PLATEGA_SECRET", environment)
        service = yaml.safe_load(
            self.environment.get_template("rehearsal-app-compose.yaml.j2").render(values)
        )["services"]["backend"]
        self.assertEqual(service["restart"], "no")
        self.assertEqual(service["tmpfs"], ["/tmp:rw,noexec,nosuid,size=16m"])
        self.assertIn("127.0.0.1", service["command"])
        self.assertEqual(
            service["image"],
            "sha256:c20374050abaa707d5aee033c68123210c33483ee9227b26c1eca57be429cd50",
        )
        services = yaml.safe_load(
            self.environment.get_template("rehearsal-app-compose.yaml.j2").render(values)
        )["services"]
        self.assertEqual(set(services), {"backend", "fleet-worker", "product-analytics"})
        self.assertEqual(
            services["fleet-worker"]["volumes"],
            ["./empty-inventory.json:/run/fleet/inventory.json:ro"],
        )
        for worker in (services["fleet-worker"], services["product-analytics"]):
            self.assertEqual(worker["restart"], "no")
            self.assertEqual(worker["env_file"], ["./app.env"])
            self.assertTrue(worker["healthcheck"]["disable"])

    def test_origins_are_private_and_preserve_tls_verification_identity(self) -> None:
        value = self.environment.get_template("origin.Caddyfile.j2").render(self.values)
        self.assertEqual(value.count("bind 10.77.29.1"), 2)
        self.assertIn("auto_https off", value)
        self.assertIn("api.prettylisavpn.com.crt", value)
        self.assertIn("handle /_ha/ready", value)

    def test_candidate_ingress_checks_authority_and_never_retries_requests(self) -> None:
        value = self.environment.get_template("ingress.Caddyfile.j2").render()
        self.assertIn("lb_try_duration 0s", value)
        self.assertIn("health_uri /_ha/ready", value)
        self.assertIn("health_passes 2", value)
        self.assertIn("health_fails 2", value)
        self.assertIn("tls_server_name {args[0]}", value)
        self.assertNotIn("tls_insecure_skip_verify", value)
        self.assertEqual(value.count("bind 127.0.0.1 10.77.29.3"), 2)
        self.assertIn("api.prettylisavpn.com:18443", value)

    def test_shared_test_tunnels_expose_only_fixed_data_and_readiness_targets(self) -> None:
        sshd = self.environment.get_template("test-data.sshd.j2").render(self.values)
        self.assertIn("AllowTcpForwarding local", sshd)
        self.assertIn("PermitOpen 127.0.0.1:5432 127.0.0.1:6379 10.77.29.1:18091", sshd)
        self.assertIn("PermitListen none", sshd)
        self.assertIn("ForceCommand /usr/bin/false", sshd)
        config = (ROOT / "test-data-haproxy.cfg").read_text()
        binds = [line.strip() for line in config.splitlines() if line.strip().startswith("bind ")]
        self.assertEqual(
            set(binds),
            {
                "bind 127.0.0.1:15432",
                "bind 172.17.0.1:15432",
                "bind 127.0.0.1:16379",
                "bind 172.17.0.1:16379",
            },
        )
        self.assertEqual(config.count("on-marked-down shutdown-sessions"), 2)
        self.assertEqual(config.count("uri /active"), 2)
        self.assertIn("retries 0", config)

    def test_production_api_is_wireguard_only_and_trusts_fixed_ha_ingresses(self) -> None:
        value = self.environment.get_template("production-api.Caddyfile.j2").render(self.values)
        self.assertIn("http://:18092", value)
        self.assertIn("http://:18093", value)
        self.assertIn("http://:18094", value)
        self.assertEqual(value.count("bind 10.77.29.1"), 3)
        self.assertIn("bind 10.77.29.1", value)
        self.assertIn("trusted_proxies static 10.77.29.1/32 10.77.29.2/32 10.77.29.3/32", value)
        self.assertIn("trusted_proxies_strict", value)
        self.assertNotIn("0.0.0.0", value)

    def test_testing_download_relay_is_read_only_scoped_and_verifies_https(self) -> None:
        value = self.environment.get_template("production-api.Caddyfile.j2").render(self.values)
        relay = value.split("http://:18094", 1)[1]
        self.assertIn("path /dashboard/downloads/*", relay)
        self.assertEqual(relay.count("method GET HEAD"), 2)
        self.assertEqual(relay.count("reverse_proxy https://api.test.prettylisavpn.com"), 2)
        self.assertIn("respond 404", relay)
        self.assertNotIn("tls_insecure_skip_verify", relay)


if __name__ == "__main__":
    unittest.main()
