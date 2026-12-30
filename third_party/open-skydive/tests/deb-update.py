"""Exercise the packaged DEB helper without asking for privileges or touching system packages."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("helper", Path(__file__).resolve().parents[1] / "tools/install-update.py")
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)


def manifest(data):
    sha = hashlib.sha256(data).hexdigest()
    asset = {"name": "open-skydive_0.7.0_amd64.deb", "sha256": sha}
    response = io.BytesIO(json.dumps({"version": "0.7.0", "assets": {"linux-x64-deb": asset}}).encode())
    response.geturl = lambda: helper.MANIFEST
    return sha, response


class DebUpdate(unittest.TestCase):
    def test_rejects_untrusted_input_before_package_tools(self):
        for version, data, wrong_digest in [
            ("0.7.1", b"ok", False), ("0.7.0", b"ok", True), ("0.7.0", b"changed", False)
        ]:
            sha, response = manifest(b"ok")
            with patch.object(helper, "urlopen", return_value=response), patch.object(helper, "subprocess") as tools:
                with self.assertRaises(ValueError):
                    helper.install(version, "0" * 64 if wrong_digest else sha, io.BytesIO(data))
                self.assertFalse(tools.mock_calls)

    @unittest.skipUnless(sys.platform == "linux", "requires dpkg")
    def test_upgrade_in_private_dpkg_database(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            admin = root / "db"
            admin.mkdir()
            (admin / "status").touch()
            control = root / "pkg/DEBIAN"
            control.mkdir(parents=True)
            base = "Package: open-skydive\nArchitecture: amd64\nMaintainer: Test <test@example.org>\nDescription: Test\n"
            deb = root / "test.deb"

            def build(version):
                (control / "control").write_text(base + f"Version: {version}\n")
                subprocess.run(["dpkg-deb", "--build", control.parent, deb], check=True)
                return deb.read_bytes()

            run = subprocess.run

            def unpack(package):
                return run(["dpkg", f"--admindir={admin}", f"--instdir={root}",
                            "--force-not-root", "--install", package], check=True)

            build("0.6.5")
            unpack(deb)
            data = build("0.7.0")
            sha, response = manifest(data)

            def isolated(cmd, **options):
                if cmd[0] == "/usr/bin/apt-get":
                    self.assertEqual(cmd[1:-1], ["--no-remove", "--no-install-recommends", "-y", "install"])
                    run([cmd[0], "--simulate", *cmd[1:]], **options)
                    return unpack(cmd[-1])
                if cmd[0] == "/usr/bin/dpkg-query":
                    cmd = [cmd[0], f"--admindir={admin}", *cmd[1:]]
                return run(cmd, **options)

            with patch.object(helper, "urlopen", return_value=response), patch.object(subprocess, "run", isolated):
                helper.install("0.7.0", sha, io.BytesIO(data))
                self.assertEqual(helper.installed_version(), "0.7.0")


if __name__ == "__main__":
    unittest.main()
