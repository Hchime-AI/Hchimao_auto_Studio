"""Web-browser launcher entry point for Hchimao Studio web.exe."""
import sys

import webui


if __name__ == "__main__":
    args = ["--web"] + [a for a in sys.argv[1:] if a != "--desktop"]
    webui.main(args, script_file=__file__)
