"""Start the Windows studio with or without the bundled Python runtime."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
from urllib.parse import urlsplit
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
STUDIO = "http://127.0.0.1:5173"
DEFAULT_COMFY = "http://127.0.0.1:8188"
REQUIRED_MODELS = {
    "diffusion_models": "wan2.2_ti2v_5B_fp16.safetensors",
    "text_encoders": "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
    "vae": "wan2.2_vae.safetensors",
}


class LauncherError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


HTTP = build_opener(ProxyHandler({}), NoRedirect())


def read_json(path: Path) -> dict:
    try:
        value = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise LauncherError(f"Impossible de lire {path.name} : {exc}") from exc
    if not isinstance(value, dict):
        raise LauncherError(f"{path.name} doit contenir un objet JSON.")
    return value


def studio_settings(root: Path) -> dict:
    config = root / "config" / "settings.json"
    if not config.exists():
        config.parent.mkdir(parents=True, exist_ok=True)
        template = (config.parent / "settings.example.json").read_bytes()
        try:
            with config.open("xb") as target:
                target.write(template)
        except FileExistsError:
            pass  # An existing Smart Setup or another launcher already created it.
    return read_json(config)


def local_engine(settings: dict) -> str:
    raw = str(settings.get("comfyui_url", DEFAULT_COMFY)).strip().rstrip("/")
    parts = urlsplit(raw)
    if (parts.scheme != "http" or parts.hostname not in {"127.0.0.1", "localhost", "::1"} or
        parts.username or parts.password or parts.path or parts.query or parts.fragment):
        raise LauncherError("Le lanceur accepte uniquement une adresse ComfyUI locale, par exemple http://127.0.0.1:8188.")
    try:
        port = parts.port if parts.port is not None else 80
    except ValueError as exc:
        raise LauncherError("Le port ComfyUI est invalide.") from exc
    if port < 1:
        raise LauncherError("Le port ComfyUI est invalide.")
    return raw


def api_json(url: str) -> dict:
    try:
        with HTTP.open(url, timeout=1) as response:
            value = json.loads(response.read(2_000_000))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def build_id(root: Path) -> str:
    return (root / "frontend" / "studio-build.txt").read_text(encoding="ascii").strip()


def studio_ready(root: Path = ROOT) -> bool:
    info = api_json(STUDIO + "/api/health")
    return (info.get("app") == "personal-video-ai" and info.get("ui") == "ready"
            and info.get("build") == build_id(root))


def studio_port_error(root: Path) -> LauncherError:
    info = api_json(STUDIO + "/api/health")
    if info.get("app") == "personal-video-ai":
        return LauncherError("Une autre version de v studio occupe le port 5173. Fermez la fenêtre du serveur de l’ancien studio (pas seulement son onglet), puis relancez. ComfyUI peut rester ouvert.")
    return LauncherError("Le port 5173 est déjà utilisé. Fermez l’ancienne fenêtre Vite ou l’autre application locale, puis relancez.")


def comfy_ready(url: str) -> bool:
    value = api_json(url + "/system_stats")
    return isinstance(value.get("system"), dict) and isinstance(value.get("devices"), list)


def port_busy(url: str) -> bool:
    parts = urlsplit(url)
    try:
        with socket.create_connection((parts.hostname, parts.port or 80), timeout=.5):
            return True
    except OSError:
        return False


def wait_ready(check, process, timeout: int) -> bool:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if check():
            return True
        if process.poll() is not None:
            return False
        time.sleep(1)
    return False


def python_path(root: Path) -> Path:
    bundled = root / "runtime" / "python.exe"
    venv = root / "backend" / ".venv"
    return bundled if bundled.is_file() else venv / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def requirements_ready(python: Path) -> bool:
    if not python.is_file():
        return False
    return subprocess.run([str(python), "-X", "utf8", "-c", "import fastapi, httpx, uvicorn"],
                          capture_output=True, check=False).returncode == 0


def prepare(root: Path) -> Path:
    if sys.version_info < (3, 11):
        raise LauncherError("Utilisez Python 3.11 ou plus récent, ou le kit Windows complet.")
    python = python_path(root)
    if not requirements_ready(python):
        if (root / "runtime" / "python.exe").is_file():
            raise LauncherError("Le Python intégré est incomplet. Décompressez à nouveau tout le ZIP dans un nouveau dossier.")
        if not python.is_file():
            print("Création de l’environnement Python local…", flush=True)
            subprocess.run([sys.executable, "-m", "venv", str(root / "backend" / ".venv")], check=True)
        subprocess.run([str(python), "-m", "pip", "install", "-r", str(root / "backend" / "requirements.txt")], check=True)
    dist = root / "frontend" / "dist" / "index.html"
    if not dist.is_file():
        name = "npm.cmd" if os.name == "nt" else "npm"
        if not shutil.which(name):
            raise LauncherError("Node.js LTS et npm sont nécessaires pour préparer le code source. Le kit Windows contient déjà l’interface.")
        command = [os.environ.get("ComSpec", "cmd.exe"), "/d", "/c", name] if os.name == "nt" else [name]
        subprocess.run([*command, "ci"], cwd=root / "frontend", check=True)
        subprocess.run([*command, "run", "build"], cwd=root / "frontend", check=True)
    studio_settings(root)
    return python


def directory(value: str) -> Path | None:
    value = value.strip().strip('"')
    if not value:
        return None
    path = Path(os.path.expandvars(value)).expanduser()
    if path.name.lower() == "run_nvidia_gpu.bat":
        path = path.parent
    return path.resolve() if (path / "run_nvidia_gpu.bat").is_file() else None


def portable_dir(root: Path) -> Path | None:
    launcher = root / "config" / "launcher.local.json"
    saved = read_json(launcher).get("comfyui_portable_dir", "") if launcher.exists() else ""
    candidates = [os.environ.get("PVA_COMFYUI_PORTABLE", ""), str(saved)]
    for parent in (root, root.parent):
        candidates.extend(str(parent / name) for name in ("ComfyUI_windows_portable", "ComfyUI_windows_portable_nvidia"))
    for candidate in candidates:
        path = directory(candidate)
        if path:
            return path
    if os.name != "nt":
        return None
    try:
        selected = input("Collez le chemin du dossier ComfyUI portable (ou Entrée pour ouvrir l’atelier sans rendu) : ")
    except EOFError:
        return None
    path = directory(selected)
    if not path:
        if selected.strip():
            print("Le dossier indiqué ne contient pas run_nvidia_gpu.bat. L’atelier s’ouvrira sans moteur de rendu.")
        return None
    data = {"comfyui_portable_dir": str(path)}
    launcher.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def ensure_engine(root: Path, url: str) -> None:
    if comfy_ready(url):
        print("ComfyUI tourne déjà : réutilisation.")
        return
    if port_busy(url):
        print(f"Le port de {url} est occupé, mais ComfyUI ne répond pas encore. Vérifiez la fenêtre du moteur.")
        return
    if url not in (DEFAULT_COMFY, DEFAULT_COMFY.replace("127.0.0.1", "localhost")):
        print(f"Démarrez ComfyUI à l’adresse personnalisée {url} pour générer des vidéos.")
        return
    folder = portable_dir(root)
    if folder is None or os.name != "nt":
        print("ComfyUI non démarré. L’historique archivé et le kit LoRA restent accessibles.")
        return
    missing = [file for path, file in REQUIRED_MODELS.items() if not (folder / "ComfyUI" / "models" / path / file).is_file()]
    if missing:
        print("Poids Wan absents des dossiers standard (ignorez ceci si vous utilisez un dossier de modèles partagé) :")
        for file in missing:
            print("  " + file)
    print("Démarrage de ComfyUI. Cela peut prendre une minute…", flush=True)
    engine = subprocess.Popen([os.environ.get("ComSpec", "cmd.exe"), "/d", "/c", "run_nvidia_gpu.bat"], cwd=folder,
                              creationflags=getattr(subprocess, "CREATE_NEW_CONSOLE", 0))
    if not wait_ready(lambda: comfy_ready(url), engine, 120):
        print("ComfyUI n’a pas confirmé le démarrage. Consultez sa fenêtre ; l’atelier s’ouvre quand même.")


def open_studio(root: Path, python: Path, browser: bool = True) -> None:
    if not studio_ready(root):
        if port_busy(STUDIO):
            raise studio_port_error(root)
        env = dict(os.environ, PVA_SERVE_UI="1")
        print("Démarrage de v studio…", flush=True)
        server = subprocess.Popen([str(python), "-X", "utf8", "-m", "uvicorn", "app.main:app",
                                   "--app-dir", str(root / "backend"), "--host", "127.0.0.1", "--port", "5173"],
                                  cwd=root / "backend", env=env, creationflags=getattr(subprocess, "CREATE_NEW_CONSOLE", 0))
        if not wait_ready(lambda: studio_ready(root), server, 35):
            raise LauncherError("Le serveur du studio n’a pas démarré. Consultez sa fenêtre avant de la fermer.")
    print(f"Studio prêt : {STUDIO}", flush=True)
    if browser:
        webbrowser.open(STUDIO)


def main() -> int:
    args = argparse.ArgumentParser(description="v studio, lanceur local")
    args.add_argument("--desktop-server", action="store_true", help="Serveur local de la fenêtre Windows (sans navigateur ni console ComfyUI)")
    args.add_argument("--prepare", action="store_true", help="Préparer le projet sans lancer de serveur")
    check = args.parse_args()
    print("=== v studio | Atelier video local ===", flush=True)
    try:
        if check.prepare:
            prepare(ROOT)
            print("Préparation terminée. Lancez maintenant Lancer-Studio.bat.")
            return 0
        python = python_path(ROOT)
        if not (ROOT / "frontend" / "dist" / "index.html").is_file() or not requirements_ready(python):
            raise LauncherError("La copie n’est pas préparée. Exécutez Preparer-Studio.bat ou prenez le ZIP Windows complet.")
        settings = studio_settings(ROOT)
        if not studio_ready(ROOT) and port_busy(STUDIO):
            raise studio_port_error(ROOT)
        if check.desktop_server:
            # The native host owns this server and verifies its unique startup marker.
            if port_busy(STUDIO):
                raise studio_port_error(ROOT)
            local_engine(settings)
            os.environ["PVA_SERVE_UI"] = "1"
            sys.path.insert(0, str(ROOT / "backend"))
            import uvicorn
            server = uvicorn.Server(uvicorn.Config("app.main:app", host="127.0.0.1", port=5173,
                                                  timeout_graceful_shutdown=4))
            if os.environ.get("PVA_DESKTOP_CONTROL") == "stdin":
                # Close gracefully on Quit or when the owning host's pipe closes.
                import threading
                def await_close():
                    try:
                        sys.stdin.readline()
                    finally:
                        server.should_exit = True
                threading.Thread(target=await_close, daemon=True).start()
            server.run()
            return 0
        ensure_engine(ROOT, local_engine(settings))
        open_studio(ROOT, python)
        return 0
    except (LauncherError, OSError, ValueError, subprocess.SubprocessError) as exc:
        print(f"Impossible de continuer : {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
