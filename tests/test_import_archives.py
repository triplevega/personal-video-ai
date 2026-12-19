from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts.import_archives import import_archives


class ImportArchivesTest(unittest.TestCase):
    def test_copy_only_known_archives_and_never_merge(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            old=root/"ancien"/"data"
            new=root/"nouveau"/"data"
            (old/"stills").mkdir(parents=True)
            (old/"clips").mkdir()
            (old/"jobs.sqlite3").write_bytes(b"ancien index")
            (old/"stills"/"plan.png").write_bytes(b"png")
            (old/"clips"/"plan.mp4").write_bytes(b"mp4")
            (old/"docs.txt").write_text("private")
            self.assertEqual(import_archives(old.parent,new),3)
            self.assertEqual((new/"stills"/"plan.png").read_bytes(),b"png")
            self.assertFalse((new/"docs.txt").exists())
            self.assertTrue((old/"clips"/"plan.mp4").exists())
            with self.assertRaisesRegex(ValueError,"contient déjà"):
                import_archives(old,new)
            self.assertEqual((new/"jobs.sqlite3").read_bytes(),b"ancien index")

    def test_reject_sqlite_work_in_progress(self):
        with TemporaryDirectory() as tmp:
            old=Path(tmp)/"data";old.mkdir()
            (old/"stills.sqlite3-wal").touch()
            with self.assertRaisesRegex(ValueError,"Ferme"):
                import_archives(old,Path(tmp)/"nouveau"/"data")
