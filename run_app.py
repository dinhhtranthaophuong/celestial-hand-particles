import functools
import http.server
import os
import shutil
import socketserver
import subprocess
import sys
import threading
import webbrowser


ROOT_DIR = os.path.dirname(os.path.abspath(__file__))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def find_browser():
    if sys.platform == "win32":
        candidates = [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ]
    elif sys.platform == "darwin":
        candidates = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
    else:
        candidates = []

    for path in candidates:
        if os.path.exists(path):
            return path
    return (
        shutil.which("google-chrome")
        or shutil.which("chrome")
        or shutil.which("chromium")
        or shutil.which("chromium-browser")
        or shutil.which("microsoft-edge")
        or shutil.which("msedge")
    )


def main():
    handler = functools.partial(QuietHandler, directory=ROOT_DIR)
    socketserver.TCPServer.allow_reuse_address = True

    with socketserver.TCPServer(("127.0.0.1", 0), handler) as httpd:
        port = httpd.server_address[1]
        url = f"http://127.0.0.1:{port}"

        server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        server_thread.start()

        browser = find_browser()
        if browser:
            base_profile_dir = (
                os.environ.get("LOCALAPPDATA")
                or os.path.expanduser("~/.config")
                or ROOT_DIR
            )
            profile_dir = os.path.join(base_profile_dir, "SparkleHandTrackerProfile")
            os.makedirs(profile_dir, exist_ok=True)
            print(f"Opening Sparkle HandTracker windows ({url})...")
            main_proc = subprocess.Popen(
                [
                    browser,
                    f"--app={url}",
                    "--window-size=1100,820",
                    "--window-position=40,40",
                    f"--user-data-dir={profile_dir}",
                    "--no-first-run",
                    "--no-default-browser-check",
                ]
            )
            controls_proc = subprocess.Popen(
                [
                    browser,
                    f"--app={url}/controls.html",
                    "--window-size=410,840",
                    "--window-position=1150,40",
                    f"--user-data-dir={profile_dir}",
                    "--no-first-run",
                    "--no-default-browser-check",
                ]
            )
            try:
                main_proc.wait()
            except KeyboardInterrupt:
                main_proc.terminate()
            finally:
                if controls_proc.poll() is None:
                    controls_proc.terminate()
        else:
            print(f"Opening in default browser: {url}")
            webbrowser.open(url)
            try:
                input("Press Enter to close...\n")
            except (KeyboardInterrupt, EOFError):
                pass

        httpd.shutdown()


if __name__ == "__main__":
    sys.exit(main())
