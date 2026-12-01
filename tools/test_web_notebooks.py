#!/usr/bin/env python3
"""Run the project notebook browser regression with local Chrome, one mock gateway with two synthetic accounts and disposable storage."""
import json
import os
from pathlib import Path
import signal
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit

WEB = Path(__file__).resolve().parents[1] / "web"
sys.path.insert(0, str(WEB))
import protocol_test
import serve


def main():
    chrome = shutil.which("google-chrome") or shutil.which("chromium")
    if not chrome:
        raise SystemExit("Chrome or Chromium required for the notebook UI regression")
    mock = protocol_test.MockHermes().start()
    complete = threading.Event()
    result = {}
    proxy_calls = []
    blocked = False

    class Handler(serve.Handler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path == "/__test__":
                html = ('<!doctype html><meta charset="utf-8"><iframe id="ui" src="/" '
                        'style="width:1280px;height:840px"></iframe><script>const gateway = '
                        + json.dumps(mock.base) + ';</script><script src="/__test__.js"></script>')
                data = html.encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html;charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif self.path == "/__test__.js":
                data = Path(__file__).with_suffix(".js").read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/javascript;charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif self.path == "/__relay__":
                data = (WEB / "index.html").read_text().replace("<head>", '<head><meta name="hermes-workbench-url" content="' + mock.base + '">').encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html;charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif self.path == "/__calls__":
                self._json(200, len(proxy_calls) + len(mock.log))
            else:
                super().do_GET()

        def _proxy(self):
            proxy_calls.append((self.command, urlsplit(self.path).path))
            if blocked or self.command != "GET" or self.headers.get("X-Hermes-Base") != mock.base:
                self._json(503, {"error": "fixture allows reads from the test gateway only"})
                return
            super()._proxy()

        def do_POST(self):
            nonlocal blocked
            if self.path in ("/__offline__", "/__online__"):
                blocked = self.path == "/__offline__"
                self._json(200, {})
            elif self.path == "/__account_b__":
                with mock.lock:
                    mock.key = "mock-account-b"
                    mock.messages["s_weekly"][1]["content"] = "仅合成账号乙的回复"
                self._json(200, {})
            elif self.path == "/__result__":
                result.update(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                self._json(200, {})
                complete.set()
            else:
                super().do_POST()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    mock.relay_origins.add(f"http://127.0.0.1:{server.server_port}")
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix="hermes-notebooks-") as temp:
            profile = Path(temp) / "profile"
            downloads = Path(temp) / "downloads"
            downloads.mkdir()
            (profile / "Default").mkdir(parents=True)
            (profile / "Default" / "Preferences").write_text(json.dumps({
                "download": {"default_directory": str(downloads), "prompt_for_download": False}}))
            args = [chrome, "--headless", "--disable-background-networking", "--disable-sync",
                    "--disable-component-update", "--no-first-run", "--no-default-browser-check",
                    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                    "--window-size=1440,1000", f"--user-data-dir={profile}",
                    f"http://127.0.0.1:{server.server_port}/__test__"]
            with subprocess.Popen(args, start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as browser:
                try:
                    if not complete.wait(60):
                        raise RuntimeError(f"Browser test timed out. Mock reads: {proxy_calls}")
                    if "error" in result:
                        raise AssertionError(result["error"])
                    files = list(downloads.glob("*.md"))
                    assert len(files) == 1, list(downloads.iterdir())
                    export = files[0].read_text()
                    for value in result["exportText"]:
                        assert value in export, f"Missing exported text: {value}"
                    assert "mock-key" not in export and "mock-account-b" not in export and mock.base not in export
                    assert all(method == "GET" for method, _ in proxy_calls), proxy_calls
                    for detail in result["passed"]:
                        print("PASS", detail)
                    print("PASS downloaded Markdown contains both sources, full text and notes")
                finally:
                    os.killpg(browser.pid, signal.SIGTERM)
                    browser.wait(timeout=5)
    finally:
        server.shutdown()
        server.server_close()
        mock.stop()


if __name__ == "__main__":
    main()
