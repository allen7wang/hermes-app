#!/usr/bin/env python3
"""Run a Web workspace regression in local Chrome with a synthetic gateway and disposable storage."""
import json
import os
from pathlib import Path
import signal
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit

WEB = Path(__file__).resolve().parents[1] / "web"
sys.path.insert(0, str(WEB))
import protocol_test
import serve


def main(suite="notebooks"):
    script = Path(__file__).with_name(f"test_web_{suite}.js")
    stream_path = "/proxy/api/sessions/s_weekly/chat/stream"
    expected_inputs = ["合成草稿，模拟未保存", "合成草稿，手动发送", "合成草稿，模拟压缩", "旧标签页未保存"] if suite == "drafts" else []
    chrome = os.environ.get("HERMES_CHROME") or shutil.which("google-chrome") or shutil.which("chromium")
    if not chrome and sys.platform == "darwin":
        chrome = shutil.which("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    if not chrome:
        raise SystemExit("Chrome or Chromium required for the notebook UI regression")
    chrome = str(Path(chrome).resolve())
    mock = protocol_test.MockHermes().start()
    if suite == "exports":
        mock.messages["s_release"][4]["content"] += "\n\n" + "甲" * 180 + "全文定位🎯\n<em>字面文本</em>\n`````\n末行\n"
    allow_stream = threading.Event()
    allow_stream.set()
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
                        + json.dumps(mock.base) + ';</script><script src="/__helpers__.js"></script>'
                        '<script src="/__test__.js"></script>')
                data = html.encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html;charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif self.path in ("/__test__.js", "/__helpers__.js"):
                file = script if self.path == "/__test__.js" else script.with_name("web_browser_fixture.js")
                data = file.read_bytes()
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
            allowed = self.command == "GET" or (suite == "drafts" and self.command == "POST" and self.path == stream_path)
            if blocked or not allowed or self.headers.get("X-Hermes-Base") != mock.base:
                self._json(503, {"error": "request outside the local test fixture"})
                return
            if self.command == "POST" and not allow_stream.wait(15):
                self._json(503, {"error": "test did not release the pending stream"})
                return
            super()._proxy()

        def do_POST(self):
            nonlocal blocked
            if self.path in ("/__offline__", "/__online__"):
                blocked = self.path == "/__offline__"
                self._json(200, {})
            elif suite == "drafts" and self.path in ("/__hold_stream__", "/__release_stream__"):
                if self.path == "/__hold_stream__":
                    allow_stream.clear()
                else:
                    allow_stream.set()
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
        with tempfile.TemporaryDirectory(prefix=f"hermes-{suite}-") as temp:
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
                    # Chrome can finish a small local download after the browser has reported success.
                    expected_files = 0 if suite in ("drafts", "search", "review", "library", "vault", "backup_review") else 1
                    for _ in range(100):
                        files = list(downloads.glob("*.json" if suite in ("project_backup", "vault_lifecycle") else "*.md"))
                        if len(files) >= expected_files:
                            break
                        time.sleep(0.05)
                    if suite == "notebooks":
                        assert len(files) == 1, list(downloads.iterdir())
                        export = files[0].read_text()
                        for value in result["exportText"]:
                            assert value in export, f"Missing exported text: {value}"
                        assert "mock-key" not in export and "mock-account-b" not in export and mock.base not in export
                    elif suite == "documents":
                        assert len(files) == 1 and files[0].name == "调研手记.md", files
                        export = files[0].read_bytes().decode("utf-8")
                        prefix = "# 调研手记\n\n## 1. 复盘 \\[提纲\\]\n\n手写资料\n\n`````text\n" + result["body"] + "\n`````\n\n"
                        assert export.startswith(prefix + "## 2. " + result["sourceTitle"] + "\n\n来源角色 · "), export[:300]
                        assert result["clip"] in export and export.endswith("```text\n合成摘录笔记\n```\n")
                        assert "只在别处" not in export and "mock-key" not in export and mock.base not in export
                    elif suite == "project_backup":
                        assert len(files) == 1 and files[0].name == "合成项目 - 项目备份.json", files
                        assert files[0].read_bytes() == result["backupText"].encode("utf-8")
                    elif suite == "vault_lifecycle":
                        assert len(files) == 1 and files[0].name == "Hermes - 加密资料库备份.json", files
                        assert files[0].read_bytes() == result["encrypted"].encode("utf-8")
                    elif suite == "review_collection":
                        assert len(files) == 1 and files[0].name == "信使 - 核对选编.md", files
                        assert list(downloads.iterdir()) == files
                        assert files[0].read_bytes() == result["preview"].encode("utf-8")
                        for excluded in ("mock-key", mock.base, "仅供核对", "不该导出的第一份"):
                            assert excluded not in result["preview"]
                    elif suite == "exports":
                        assert len(files) == 1 and files[0].name == "项目发布复盘 - 所选消息.md", files
                        assert files[0].read_bytes() == result["preview"].encode("utf-8"), "download differs from reviewed text"
                        assert "mock-key" not in result["preview"] and mock.base not in result["preview"]
                    elif suite == "transcript":
                        assert len(files) == 1 and files[0].name == "项目发布复盘.md", files
                        full = files[0].read_text()
                        assert "On branch release/5.0" in full and "顺便推送发布分支。" in full
                        assert "会话已压缩" in full and "You are Hermes." not in full
                    elif suite in ("review", "library", "backup_review"):
                        assert not list(downloads.iterdir()), list(downloads.iterdir())
                    else:
                        assert not files, files
                    assert [call for call in proxy_calls if call[0] != "GET"] == [("POST", stream_path)] * len(expected_inputs)
                    posts = [entry["body"] for entry in mock.log if entry["method"] == "POST"]
                    assert posts == [{"input": value} for value in expected_inputs], posts
                    for detail in result["passed"]:
                        print("PASS", detail)
                    if suite == "notebooks":
                        print("PASS downloaded Markdown contains both sources, full text and notes")
                    elif suite == "documents":
                        print("PASS downloaded UTF-8 file preserves authored text, fences, clip provenance and note; zero gateway writes")
                    elif suite == "project_backup":
                        print("PASS actual downloaded JSON matches preview and no gateway writes")
                    elif suite == "vault_lifecycle":
                        print("PASS actual portable encrypted JSON matches backup and no gateway writes")
                    elif suite == "review_collection":
                        print("PASS one explicit local Markdown download equals preview byte for byte, no gateway writes")
                    elif suite == "exports":
                        print("PASS selected UTF-8 download matches preview byte for byte")
                    elif suite == "transcript":
                        print("PASS original full transcript downloads in a fresh browser profile")
                    elif suite in ("review", "library", "backup_review"):
                        print(f"PASS {suite} generated no downloads or gateway writes")
                    elif suite in ("search", "vault"):
                        print(f"PASS {suite} created no downloads or gateway writes")
                    elif suite == "project_crypto":
                        print("PASS encrypted single-project compatibility; no gateway writes")
                    else:
                        print("PASS only the four explicit sends reached the synthetic gateway, once each")
                finally:
                    if browser.poll() is None:
                        os.killpg(browser.pid, signal.SIGTERM)
                    browser.wait(timeout=5)
    finally:
        server.shutdown()
        server.server_close()
        mock.stop()


if __name__ == "__main__":
    main()
