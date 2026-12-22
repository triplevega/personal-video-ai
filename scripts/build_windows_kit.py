"""Pack a vetted Python embeddable archive, Windows wheels and the built app."""
from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
from tempfile import TemporaryDirectory
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PYTHON_VERSION = "3.14.11"
PYTHON_SHA256 = "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964"


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file,"sha256").hexdigest()


def extract(package: Path, destination: Path, *, wheel: bool = False) -> None:
    with zipfile.ZipFile(package) as archive:
        for info in archive.infolist():
            if info.is_dir():
                continue
            path = PurePosixPath(info.filename)
            if path.is_absolute() or ".." in path.parts or stat.S_ISLNK(info.external_attr >> 16):
                raise ValueError(f"Chemin d’archive invalide : {info.filename}")
            if wheel and path.parts[0].endswith(".data"):
                if len(path.parts) < 3 or path.parts[1] not in ("purelib","platlib"):
                    continue
                path = PurePosixPath(*path.parts[2:])
            full = destination.joinpath(*path.parts)
            full.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, full.open("wb") as target:
                shutil.copyfileobj(source,target)


def build(python_embed: Path, wheels: Path, output: Path, executable_out: Path | None, desktop_build: Path | None = None) -> None:
    if digest(python_embed) != PYTHON_SHA256:
        raise ValueError("Le SHA-256 de l’archive Python officielle ne correspond pas.")
    if not (ROOT/"frontend/dist/index.html").is_file():
        raise ValueError("Construisez d’abord l’interface : cd frontend, npm ci, npm run build.")
    packages = sorted(wheels.glob("*.whl"))
    lock = (ROOT / "scripts" / "windows-requirements.txt").read_text()
    expected = {line.split("==")[0].replace("-","_").lower(): line.split("==")[1].strip()
                for line in lock.splitlines() if "==" in line and not line.startswith("#")}
    actual = {}
    for package in packages:
        name,version,*tags = package.stem.split("-")
        if tags[-1] not in ("any","win_amd64"):
            raise ValueError(f"Roue prévue pour une autre plateforme : {package.name}")
        actual[name.lower()] = version
    if actual != expected or len(packages) != len(expected):
        raise ValueError("Les roues ne correspondent pas aux versions du kit.")
    with TemporaryDirectory(prefix="pva-win-build-") as work:
        kit = Path(work)/"v studio"
        kit.mkdir()
        tracked = subprocess.check_output(["git","ls-files","-z"],cwd=ROOT).decode().split("\0")
        for name in tracked:
            if not name or not (ROOT/name).is_file():
                continue
            target = kit/name
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(ROOT/name,target)
        shutil.copytree(ROOT/"frontend/dist",kit/"frontend/dist")
        runtime = kit/"runtime"
        extract(python_embed,runtime)
        (runtime/"python314._pth").write_text("python314.zip\n.\nLib\\site-packages\n",encoding="ascii")
        for package in packages:
            extract(package,runtime/"Lib/site-packages",wheel=True)
        executable = kit/"Lancer-Studio.exe"
        subprocess.run(["go","build","-trimpath","-ldflags=-s -w","-o",str(executable),"scripts/launcher/main.go"],
                       cwd=ROOT,env=dict(os.environ,GOOS="windows",GOARCH="amd64",CGO_ENABLED="0"),check=True)
        if executable_out:
            shutil.copyfile(executable,executable_out)
        if desktop_build:
            native_files = ("v studio.exe", "v studio.exe.config", "Microsoft.Web.WebView2.Core.dll",
                            "Microsoft.Web.WebView2.WinForms.dll", "runtimes/win-x64/native/WebView2Loader.dll",
                            "Licence-WebView2.txt", "Notice-WebView2.txt")
            for name in native_files:
                source = desktop_build / name
                if not source.is_file():
                    raise ValueError(f"Fichier natif ou licence manquant : {name}")
                dest = kit / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, dest)
            shutil.copyfile(kit / native_files[4], kit / "WebView2Loader.dll")
        goroot = Path(subprocess.check_output(["go","env","GOROOT"],text=True).strip())
        shutil.copyfile(goroot/"LICENSE",kit/"Licence-Go.txt")
        notices = kit/"Licences interface"
        notices.mkdir()
        for package in ("react","react-dom","scheduler","fflate"):
            shutil.copyfile(ROOT/"frontend/node_modules"/package/"LICENSE",notices/(package+".txt"))
        (kit/"A LIRE - Kit Windows.txt").write_text(
            "v studio | Kit Windows 64 bits\n\n"
            "1. Extrayez tout le ZIP. ComfyUI Portable NVIDIA et les trois poids Wan sont requis pour générer des vidéos.\n"
            "2. Double-cliquez sur Lancer-Studio.exe ou Lancer-Studio.bat, pas sur les deux.\n"
            "3. L’atelier s’ouvre sur http://127.0.0.1:5173. Consultez le PDF joint pour les liens et le test hors ligne.\n\n"
            "Python et l’interface sont inclus. Ce kit ne lance aucun téléchargement de modèles.\n"
            "Lanceur compilé pour Windows x64, non signé. Pour utiliser le script lisible, choisissez Lancer-Studio.bat.\n"
            "Python embarqué : https://www.python.org/downloads/release/python-31411/\n"
            f"SHA-256 de l’archive Python {PYTHON_VERSION} x64 : {PYTHON_SHA256}\n"
            "Licences Python et pistes des bibliothèques : runtime/LICENSE.txt et runtime/Lib/site-packages/*.dist-info.\n",
            encoding="utf-8")
        if desktop_build:
            with (kit / "A LIRE - Kit Windows.txt").open("a", encoding="utf-8") as instructions:
                instructions.write("\nVersion native : lancez v studio.exe. Consultez docs/version-windows-autonome.md pour récupérer les projets et installer les raccourcis.\n")
        manifest = kit/"Versions et empreintes.txt"
        manifest.write_text("\n".join(f"{digest(p)}  {p.name}" for p in packages)+"\n",encoding="utf-8")
        with zipfile.ZipFile(output,"w",zipfile.ZIP_DEFLATED,compresslevel=5) as archive:
            for file in sorted(kit.rglob("*")):
                if file.is_file():
                    archive.write(file,file.relative_to(kit.parent).as_posix())
    with zipfile.ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise OSError("Le ZIP final a échoué la vérification d’intégrité.")


if __name__ == "__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("python_embed",type=Path)
    cli.add_argument("wheels",type=Path)
    cli.add_argument("output",type=Path)
    cli.add_argument("--exe",type=Path)
    cli.add_argument("--desktop-build",type=Path,help="Sortie du build Windows WebView2 avec les notices de licence")
    args=cli.parse_args()
    build(args.python_embed.resolve(),args.wheels.resolve(),args.output.resolve(),args.exe,args.desktop_build.resolve() if args.desktop_build else None)
