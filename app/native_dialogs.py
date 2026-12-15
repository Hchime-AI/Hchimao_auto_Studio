"""Native OS file/folder pickers and quick filesystem root discovery."""
import os
import queue
import string
import threading

_DIALOG_LOCK = threading.Lock()
_TASK_Q = queue.Queue()
_WORKER_STARTED = False
_WORKER_INIT_LOCK = threading.Lock()


def list_quick_roots():
    """Return existing common user folders and drive roots for quick browsing."""
    roots = []
    seen = set()

    def _add(label, path, kind="dir"):
        if not path:
            return
        ap = os.path.abspath(path)
        key = os.path.normcase(ap)
        if key in seen or not os.path.isdir(ap):
            return
        seen.add(key)
        roots.append({"label": label, "path": ap, "kind": kind})

    home = os.path.expanduser("~")
    for label, sub in (
        ("Desktop", "Desktop"),
        ("Pictures", "Pictures"),
        ("Downloads", "Downloads"),
    ):
        _add(label, os.path.join(home, sub), "shortcut")

    if os.name == "nt":
        for letter in string.ascii_uppercase:
            drive = f"{letter}:\\"
            if os.path.isdir(drive):
                _add(f"{letter}:", drive, "drive")
    else:
        _add("/", "/", "drive")
        _add("Home", home, "shortcut")
    return roots


def _run_tk_dialog(kind, initial_dir=None):
    """Execute a tkinter filedialog call on the single dedicated Tk thread."""
    import tkinter as tk
    from tkinter import filedialog

    root = tk.Tk()
    try:
        root.withdraw()
        try:
            root.attributes("-topmost", True)
        except Exception:
            pass
        init = initial_dir if initial_dir and os.path.isdir(initial_dir) else None
        if kind == "dir":
            chosen = filedialog.askdirectory(parent=root, initialdir=init, title="Select Folder")
            return {"ok": True, "kind": "dir", "cancelled": not bool(chosen), "path": chosen or "", "paths": [chosen] if chosen else []}
        if kind == "onnx":
            chosen = filedialog.askopenfilename(
                parent=root,
                initialdir=init,
                title="Select Local ONNX Model",
                filetypes=[("ONNX models", "*.onnx"), ("All files", "*.*")],
            )
            return {"ok": True, "kind": "onnx", "cancelled": not bool(chosen), "path": chosen or "", "paths": [chosen] if chosen else []}
        chosen = filedialog.askopenfilenames(
            parent=root,
            initialdir=init,
            title="Select Images",
            filetypes=[
                ("Images", "*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.gif;*.avif"),
                ("All files", "*.*"),
            ],
        )
        paths = list(chosen) if chosen else []
        return {"ok": True, "kind": "files", "cancelled": not bool(paths), "path": os.path.dirname(paths[0]) if paths else "", "paths": paths}
    finally:
        try:
            root.destroy()
        except Exception:
            pass


def _tk_worker():
    """Single-thread Tk loop so repeated calls never violate Tcl thread affinity."""
    while True:
        kind, initial_dir, res_q = _TASK_Q.get()
        try:
            res_q.put(_run_tk_dialog(kind, initial_dir))
        except Exception as exc:
            res_q.put({"ok": False, "error": str(exc), "cancelled": True, "paths": []})


def _ensure_tk_worker():
    global _WORKER_STARTED
    with _WORKER_INIT_LOCK:
        if not _WORKER_STARTED:
            threading.Thread(target=_tk_worker, daemon=True, name="native-dialog-tk").start()
            _WORKER_STARTED = True


def pick_local_path(kind="dir", initial_dir=None):
    """Open a native OS folder/image/onnx picker and return structured selection info."""
    if kind not in ("dir", "files", "onnx"):
        raise ValueError("Unsupported picker kind: %s" % kind)
    with _DIALOG_LOCK:
        _ensure_tk_worker()
        res_q = queue.Queue(maxsize=1)
        _TASK_Q.put((kind, initial_dir, res_q))
        return res_q.get()
