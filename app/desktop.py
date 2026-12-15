"""Desktop window launcher using pywebview with browser fallback."""
import threading
import webbrowser


def launch_ui(url, title="Hchimao Studio", desktop=True):
    """Open *url* in a native pywebview window when requested, or system browser."""
    if not desktop:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
        return False

    try:
        import webview

        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.create_window(
            title,
            url,
            width=1360,
            height=880,
            min_size=(960, 640),
            text_select=True,
        )
        webview.start()
        return True
    except Exception as exc:
        print(f"[Desktop] pywebview unavailable ({exc}); falling back to browser: {url}")
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
        return False
