"""Copy an older v studio archive into a fresh kit, never merge two libraries."""
from pathlib import Path
import shutil
import stat
from tempfile import TemporaryDirectory

ROOT=Path(__file__).resolve().parents[1]
ARCHIVES=("clips","stills")
DATABASES=("jobs.sqlite3","stills.sqlite3")


def is_link(path: Path):
    info=path.lstat()
    return path.is_symlink() or bool(getattr(info,"st_file_attributes",0)&getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0))


def import_archives(old: Path, destination: Path) -> int:
    old=old.expanduser().resolve()
    src=old if old.name.lower()=="data" else old/"data"
    if not src.is_dir() or src.resolve()==destination.resolve() or is_link(src):
        raise ValueError("Choisis un ancien dossier v studio contenant data.")
    if any((src / (name+suffix)).exists() for name in DATABASES for suffix in ("-wal","-shm","-journal")):
        raise ValueError("Ferme la fenêtre du serveur de l’ancien studio avant de copier sa bibliothèque.")
    destination.mkdir(parents=True,exist_ok=True)
    if is_link(destination) or any(p.name!=".gitkeep" for p in destination.iterdir()):
        raise ValueError("Ce kit contient déjà des données. Rien n’a été fusionné ni écrasé.")
    files=[]
    for name in DATABASES:
        p=src/name
        if p.is_file() and not is_link(p):
            files.append((p,Path(name)))
    for folder in ARCHIVES:
        group=src/folder
        if group.is_dir() and not is_link(group):
            for p in group.iterdir():
                if p.is_file() and p.suffix.lower() in (".mp4",".png") and not is_link(p):
                    files.append((p,Path(folder)/p.name))
    if not files:
        raise ValueError("Aucune archive connue dans ce dossier.")
    with TemporaryDirectory(prefix="reprise-v-studio-",dir=destination.parent) as tmp:
        stage=Path(tmp)/"data"
        stage.mkdir()
        for source,relative in files:
            target=stage/relative
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(source,target)
        if any(p.name!=".gitkeep" for p in destination.iterdir()):
            raise ValueError("Le nouveau studio a écrit des données entre-temps. Rien n’a été remplacé.")
        previous=Path(tmp)/"data-neuf"
        destination.rename(previous)
        try:
            stage.rename(destination)
        except OSError:
            previous.rename(destination)
            raise
    return len(files)


if __name__=="__main__":
    print("Ferme les anciens et nouveaux serveurs v studio avant de reprendre une bibliothèque.")
    try:
        entered=input("Colle le chemin de l’ancien dossier v studio (ou Entrée pour annuler) : ").strip().strip('"')
        if entered:
            count=import_archives(Path(entered),ROOT/"data")
            print(f"{count} fichier(s) de bibliothèque copiés. L’ancien dossier est intact.")
    except (OSError,ValueError) as error:
        print(f"Copie impossible : {error}")
        raise SystemExit(1)
