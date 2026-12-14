import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path


LOCAL_PORT = 5434


def wait_for_tunnel(ssh):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if ssh.poll() is not None:
            raise RuntimeError("The PostgreSQL SSH tunnel exited during startup.")
        try:
            with socket.create_connection(("127.0.0.1", LOCAL_PORT), timeout=0.25):
                return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError("The PostgreSQL SSH tunnel did not start within 15 seconds.")


def stop(process):
    process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def run_with_tunnel(host, command):
    private_key = os.environ.pop("SCRABBLE_SSH_PRIVATE_KEY", "")
    known_hosts = os.environ.pop("SCRABBLE_SSH_KNOWN_HOSTS", "")
    if not (private_key and known_hosts and os.environ.get("SCRABBLE_DB_PASSWORD")):
        raise RuntimeError(
            "Set SCRABBLE_SSH_PRIVATE_KEY, SCRABBLE_SSH_KNOWN_HOSTS, and "
            "SCRABBLE_DB_PASSWORD to use the PostgreSQL SSH tunnel."
        )
    if os.environ.get("DATABASE_URL"):
        raise RuntimeError("Remove DATABASE_URL to use the PostgreSQL SSH tunnel.")

    os.environ["SCRABBLE_DB_HOST"] = "127.0.0.1"
    os.environ["SCRABBLE_DB_PORT"] = str(LOCAL_PORT)
    with tempfile.TemporaryDirectory(prefix="scrabble-ssh-") as directory:
        identity = Path(directory) / "identity"
        identity.touch(mode=0o600)
        identity.write_text(private_key.rstrip() + "\n")
        host_keys = Path(directory) / "known_hosts"
        host_keys.write_text(known_hosts.rstrip() + "\n")

        ssh = subprocess.Popen([
            "ssh", "-F", "/dev/null", "-NT",
            "-i", str(identity),
            "-o", "BatchMode=yes",
            "-o", "IdentitiesOnly=yes",
            "-o", "ExitOnForwardFailure=yes",
            "-o", "StrictHostKeyChecking=yes",
            "-o", f"UserKnownHostsFile={host_keys}",
            "-o", "GlobalKnownHostsFile=/dev/null",
            "-o", "ConnectTimeout=10",
            "-o", "ServerAliveInterval=15",
            "-o", "ServerAliveCountMax=3",
            "-L", f"127.0.0.1:{LOCAL_PORT}:127.0.0.1:5433",
            f"scrabble-tunnel@{host}",
        ])
        try:
            wait_for_tunnel(ssh)
            app = subprocess.Popen(command)
            try:
                while app.poll() is None:
                    if ssh.poll() is not None:
                        raise RuntimeError("The PostgreSQL SSH tunnel disconnected.")
                    time.sleep(0.25)
                return app.returncode if app.returncode >= 0 else 128 - app.returncode
            finally:
                stop(app)
        finally:
            stop(ssh)


def exit_on_signal(signum, _frame):
    raise SystemExit(128 + signum)


if __name__ == "__main__":
    command = sys.argv[1:]
    host = os.environ.get("SCRABBLE_SSH_HOST")
    if not host:
        os.execvp(command[0], command)

    signal.signal(signal.SIGTERM, exit_on_signal)
    signal.signal(signal.SIGINT, exit_on_signal)
    try:
        sys.exit(run_with_tunnel(host, command))
    except (OSError, RuntimeError) as error:
        sys.exit(str(error))
